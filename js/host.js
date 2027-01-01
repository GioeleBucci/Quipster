import {
  ACTIVE_AVATAR_IDS,
  DEFAULT_ANSWER_TIME,
  DEFAULT_GUESS_TIME,
  DEFAULT_LANGUAGE,
  getBasePointsForRound,
  isCustomPromptRound,
  MIN_PLAYERS
} from './constants.js';
import {
  createRoom,
  fetchRoundAnswers,
  fetchRoundAuthors,
  fetchRoundGuesses,
  getServerTimestamp,
  runRoomTransaction,
  subscribeRoundAnswers,
  subscribeRoundAuthors,
  subscribeRoundGuesses,
  timestampAfterSeconds,
  timestampToMillis,
  updateRoomFields
} from './firebase.js';
import { accumulateRoundStats, selectHonorableMentions } from './awards.js';
import { normalizeLanguage, t } from './i18n.js';
import { computeRoundScoring } from './scoring.js';
import {
  enterRoom,
  getMe,
  isHost,
  loadPrompts,
  loadSavedProfile,
  notifyState,
  state
} from './state.js';

let activeKey = '';
let unsubAnswers = null;
let unsubAuthors = null;
let unsubGuesses = null;
let deadlineTimer = null;

let liveAnswers = [];
let liveAuthors = [];
let liveGuesses = [];
let transitionInFlight = null;
let lastSyncedSubmittedKey = '';

function clearHostSubscriptions() {
  if (unsubAnswers) {
    unsubAnswers();
    unsubAnswers = null;
  }
  if (unsubAuthors) {
    unsubAuthors();
    unsubAuthors = null;
  }
  if (unsubGuesses) {
    unsubGuesses();
    unsubGuesses = null;
  }
  if (deadlineTimer !== null) {
    clearTimeout(deadlineTimer);
    deadlineTimer = null;
  }
  liveAnswers = [];
  liveAuthors = [];
  liveGuesses = [];
  activeKey = '';
  lastSyncedSubmittedKey = '';
}

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickUnusedPrompt(prompts, usedIndices = []) {
  const used = new Set(usedIndices);
  const available = [];
  for (let i = 0; i < prompts.length; i++) {
    if (!used.has(i)) available.push(i);
  }
  const pool = available.length > 0 ? available : prompts.map((_, i) => i);
  const chosenIdx = pool[Math.floor(Math.random() * pool.length)];
  return { index: chosenIdx, text: prompts[chosenIdx] };
}

async function withTransitionLock(key, fn) {
  if (transitionInFlight === key) return false;
  transitionInFlight = key;
  try {
    return await fn();
  } finally {
    if (transitionInFlight === key) {
      transitionInFlight = null;
    }
  }
}

function scheduleDeadlineCheck(room) {
  if (deadlineTimer !== null) {
    clearTimeout(deadlineTimer);
    deadlineTimer = null;
  }
  if (!room || !isHost()) return;
  if (!['answering', 'guessing'].includes(room.phase)) return;

  const endsAtMs = timestampToMillis(room.phaseEndsAt);
  if (endsAtMs === null) return;

  const delay = Math.max(0, endsAtMs - Date.now() + 250);
  deadlineTimer = window.setTimeout(() => {
    deadlineTimer = null;
    if (!isHost() || !state.room) return;
    const current = state.room;
    if (current.phase === 'answering') {
      advanceFromAnswering().catch(console.error);
    } else if (current.phase === 'guessing') {
      advanceFromGuessing().catch(console.error);
    }
  }, delay);
}

async function syncLobbyScores() {
  if (!isHost() || !state.room || state.room.phase !== 'lobby' || !state.playersLoaded) return;
  const currentScores = state.room.scores || {};
  const activeUids = new Set(state.players.map((p) => p.uid));
  const missing = state.players.filter((p) => typeof currentScores[p.uid] !== 'number');
  const stale = Object.keys(currentScores).filter((uid) => !activeUids.has(uid));
  if (missing.length === 0 && stale.length === 0) return;

  const nextScores = {};
  for (const p of state.players) {
    nextScores[p.uid] = typeof currentScores[p.uid] === 'number' ? currentScores[p.uid] : 0;
  }
  try {
    await updateRoomFields(state.roomCode, { scores: nextScores });
  } catch (err) {
    console.warn('Could not sync lobby scores:', err);
  }
}

function syncSubmittedCount(phase, round, count) {
  const room = state.room;
  const code = state.roomCode;
  if (!isHost() || !code || !room || room.phase !== phase || room.round !== round) return;
  const safeCount = Math.max(0, Math.min(16, count));
  // Players increment submittedCount atomically in their own writeBatch;
  // only reconcile upward if the room counter ever lags behind live docs.
  const currentRoomCount = typeof room.submittedCount === 'number' ? room.submittedCount : 0;
  if (safeCount <= currentRoomCount) return;
  // Skip writing once everyone is in — the phase transition will advance immediately.
  if (state.players.length > 0 && safeCount >= state.players.length) return;

  const key = `${code}:${phase}:${round}:${safeCount}`;
  if (lastSyncedSubmittedKey === key) return;
  lastSyncedSubmittedKey = key;
  updateRoomFields(code, { submittedCount: safeCount }).catch((err) => {
    if (lastSyncedSubmittedKey === key) lastSyncedSubmittedKey = '';
    console.warn('Could not sync submittedCount:', err);
  });
}

function checkAnsweringComplete() {
  if (!isHost() || !state.room || state.room.phase !== 'answering' || !state.playersLoaded) return;
  if (state.players.length === 0) return;

  const authorUids = new Set(liveAuthors.map((a) => a.uid));
  const answerIds = new Set(liveAnswers.map((a) => a.id));
  const allPlayersAnswered = state.players.every((p) => authorUids.has(p.uid));
  const allAuthorsHaveAnswers =
    liveAuthors.length > 0 && liveAuthors.every((a) => answerIds.has(a.answerId));

  if (allPlayersAnswered && allAuthorsHaveAnswers) {
    advanceFromAnswering().catch(console.error);
  }
}

function checkGuessingComplete() {
  if (!isHost() || !state.room || state.room.phase !== 'guessing' || !state.playersLoaded) return;
  if (state.players.length === 0) return;

  const guesserUids = new Set(liveGuesses.map((g) => g.uid));
  const allPlayersGuessed = state.players.every((p) => guesserUids.has(p.uid));
  const allTimestampsResolved = liveGuesses.every((g) => g.submittedAt != null);
  if (allPlayersGuessed && allTimestampsResolved) {
    advanceFromGuessing().catch(console.error);
  }
}

/**
 * Idempotent reaction to room & player state.
 * Safe to invoke on every snapshot, after a host refresh, or after a host takeover.
 */
export function syncHostController() {
  const room = state.room;
  const code = state.roomCode;

  if (!code || !room || !isHost()) {
    if (activeKey) clearHostSubscriptions();
    return;
  }

  if (room.phase === 'lobby') {
    if (activeKey !== `${code}:lobby`) {
      clearHostSubscriptions();
      activeKey = `${code}:lobby`;
    }
    syncLobbyScores();
    return;
  }

  if (room.phase === 'answering') {
    const key = `${code}:answering:${room.round}`;
    if (activeKey !== key) {
      clearHostSubscriptions();
      activeKey = key;
      state.hostCounts = { round: room.round, answers: 0, guesses: 0 };

      unsubAnswers = subscribeRoundAnswers(
        code,
        room.round,
        (answers) => {
          liveAnswers = answers;
          state.hostCounts = { ...state.hostCounts, round: room.round, answers: answers.length };
          notifyState('host-counts');
          syncSubmittedCount('answering', room.round, answers.length);
          checkAnsweringComplete();
        },
        (err) => console.error('Host answers listener error:', err)
      );

      unsubAuthors = subscribeRoundAuthors(
        code,
        room.round,
        (authors) => {
          liveAuthors = authors;
          checkAnsweringComplete();
        },
        (err) => console.error('Host authors listener error:', err)
      );
    } else {
      checkAnsweringComplete();
    }
    scheduleDeadlineCheck(room);
    return;
  }

  if (room.phase === 'guessing') {
    const key = `${code}:guessing:${room.round}`;
    if (activeKey !== key) {
      clearHostSubscriptions();
      activeKey = key;
      state.hostCounts = { round: room.round, answers: room.order?.length || 0, guesses: 0 };

      unsubGuesses = subscribeRoundGuesses(
        code,
        room.round,
        (guesses) => {
          liveGuesses = guesses;
          state.hostCounts = { ...state.hostCounts, round: room.round, guesses: guesses.length };
          notifyState('host-counts');
          syncSubmittedCount('guessing', room.round, guesses.length);
          checkGuessingComplete();
        },
        (err) => console.error('Host guesses listener error:', err)
      );
    } else {
      checkGuessingComplete();
    }
    scheduleDeadlineCheck(room);
    return;
  }

  if (room.phase === 'prompting') {
    if (activeKey) clearHostSubscriptions();
    if (room.promptAuthor && state.playersLoaded && !state.playersByUid.has(room.promptAuthor)) {
      clearPromptAuthor().catch(console.error);
    }
    return;
  }

  if (room.phase === 'reveal' || room.phase === 'awards') {
    if (activeKey) clearHostSubscriptions();
    return;
  }

  if (room.phase === 'final') {
    if (activeKey) clearHostSubscriptions();
  }
}

export function stopHostController() {
  clearHostSubscriptions();
}

export async function updateHostSettings({ totalRounds, answerTime, guessTime, language }) {
  if (!isHost() || !state.room || state.room.phase !== 'lobby') return;
  const nextSettings = {
    answerTime: answerTime ?? state.room.settings?.answerTime ?? DEFAULT_ANSWER_TIME,
    guessTime: guessTime ?? state.room.settings?.guessTime ?? DEFAULT_GUESS_TIME,
    language: normalizeLanguage(language ?? state.room.settings?.language ?? DEFAULT_LANGUAGE)
  };
  await updateRoomFields(state.roomCode, {
    totalRounds: totalRounds ?? state.room.totalRounds,
    settings: nextSettings
  });
}

export async function startGame() {
  if (!isHost() || !state.room || state.room.phase !== 'lobby') return false;
  if (state.players.length < MIN_PLAYERS) return false;

  const code = state.roomCode;
  const lang = normalizeLanguage(state.room.settings?.language);
  return withTransitionLock(`${code}:start`, async () => {
    const prompts = await loadPrompts(lang);
    const chosen = pickUnusedPrompt(prompts, []);
    const scores = {};
    for (const p of state.players) {
      scores[p.uid] = 0;
    }

    return runRoomTransaction(code, (room) => {
      if (room.host !== state.uid || room.phase !== 'lobby') return null;
      const answerTime = room.settings?.answerTime || DEFAULT_ANSWER_TIME;
      return {
        phase: 'answering',
        round: 1,
        prompt: chosen.text,
        promptAuthor: null,
        usedPrompts: [chosen.index],
        order: [],
        revealIndex: 0,
        submittedCount: 0,
        scores,
        stats: {},
        awards: [],
        awardIndex: 0,
        phaseDuration: answerTime,
        phaseStartedAt: getServerTimestamp(),
        phaseEndsAt: timestampAfterSeconds(answerTime)
      };
    });
  });
}

export async function advanceFromAnswering() {
  if (!isHost() || !state.room || state.room.phase !== 'answering') return false;
  const code = state.roomCode;
  const round = state.room.round;

  return withTransitionLock(`${code}:answering:${round}`, async () => {
    // Always fetch directly so a newly taken-over host never misses submitted answers.
    const answers = await fetchRoundAnswers(code, round);
    const shuffledIds = shuffleArray(answers.map((a) => a.id));

    return runRoomTransaction(code, (room) => {
      if (room.host !== state.uid || room.phase !== 'answering' || room.round !== round) {
        return null;
      }

      if (shuffledIds.length === 0) {
        return {
          phase: 'reveal',
          order: [],
          revealIndex: 0,
          submittedCount: 0,
          phaseDuration: 0,
          phaseStartedAt: null,
          phaseEndsAt: null
        };
      }

      const guessTime = room.settings?.guessTime || DEFAULT_GUESS_TIME;
      return {
        phase: 'guessing',
        order: shuffledIds,
        revealIndex: 0,
        submittedCount: 0,
        phaseDuration: guessTime,
        phaseStartedAt: getServerTimestamp(),
        phaseEndsAt: timestampAfterSeconds(guessTime)
      };
    });
  });
}

/**
 * Pure deterministic round-point calculation (delegated to shared js/scoring.js).
 */
export function computeRoundPoints(
  authors,
  guesses,
  validAnswerIds,
  playerCount = 0,
  basePointsPerMatch
) {
  return computeRoundScoring({
    authors,
    guesses,
    validAnswerIds,
    playerCount,
    basePointsPerMatch
  }).totalEarnedByUid;
}

export async function advanceFromGuessing() {
  if (!isHost() || !state.room || state.room.phase !== 'guessing') return false;
  const code = state.roomCode;
  const round = state.room.round;

  return withTransitionLock(`${code}:guessing:${round}`, async () => {
    const [authors, guesses] = await Promise.all([
      fetchRoundAuthors(code, round),
      fetchRoundGuesses(code, round)
    ]);

    return runRoomTransaction(code, (room) => {
      if (room.host !== state.uid || room.phase !== 'guessing' || room.round !== round) {
        return null;
      }

      const basePointsPerMatch = getBasePointsForRound(room.round, room.totalRounds);
      const earned = computeRoundPoints(
        authors,
        guesses,
        room.order || [],
        state.players.length,
        basePointsPerMatch
      );
      const nextScores = { ...(room.scores || {}) };
      for (const p of state.players) {
        if (typeof nextScores[p.uid] !== 'number') nextScores[p.uid] = 0;
      }
      for (const [uid, pts] of earned.entries()) {
        nextScores[uid] = (nextScores[uid] || 0) + pts;
      }

      const nextStats = accumulateRoundStats(room.stats, {
        authors,
        guesses,
        validAnswerIds: room.order || [],
        players: state.players,
        phaseStartedAt: room.phaseStartedAt,
        phaseDurationSec: room.phaseDuration
      });

      return {
        phase: 'reveal',
        revealIndex: 0,
        submittedCount: 0,
        scores: nextScores,
        stats: nextStats,
        phaseDuration: 0,
        phaseStartedAt: null,
        phaseEndsAt: null
      };
    });
  });
}

export async function advanceRevealStep() {
  if (!isHost() || !state.room || state.room.phase !== 'reveal') return false;
  const code = state.roomCode;
  const round = state.room.round;
  const currentIdx = state.room.revealIndex;

  const lang = normalizeLanguage(state.room.settings?.language);
  return withTransitionLock(`${code}:reveal:${round}:${currentIdx}`, async () => {
    const prompts = await loadPrompts(lang);

    return runRoomTransaction(code, (room) => {
      if (
        room.host !== state.uid ||
        room.phase !== 'reveal' ||
        room.round !== round ||
        room.revealIndex !== currentIdx
      ) {
        return null;
      }

      const totalCards = (room.order || []).length;
      const isLastRound = room.round >= room.totalRounds;

      // More answer cards left in this round.
      if (currentIdx < totalCards - 1) {
        return {
          revealIndex: currentIdx + 1,
          phaseDuration: 0,
          phaseEndsAt: null
        };
      }

      // Finished last answer card and there are more rounds -> show between-round scoreboard.
      if (totalCards > 0 && currentIdx === totalCards - 1 && !isLastRound) {
        return {
          revealIndex: totalCards,
          phaseDuration: 0,
          phaseEndsAt: null
        };
      }

      // Final round finished -> Honorable Mentions intro (if any qualified) + awards + Final Leaderboard intro!
      if (isLastRound) {
        const pickedAwards = selectHonorableMentions(room.stats, state.players, room.round);
        const sequence = [];
        if (pickedAwards.length > 0) {
          sequence.push({ id: 'honorable_mentions_intro' });
          sequence.push(...pickedAwards);
        }
        sequence.push({ id: 'final_leaderboard_intro' });
        return {
          phase: 'awards',
          awards: sequence,
          awardIndex: 0,
          phaseDuration: 0,
          phaseStartedAt: null,
          phaseEndsAt: null
        };
      }

      // Start next round — either a Custom Prompt round or a normal random-prompt round.
      const nextRound = room.round + 1;
      if (isCustomPromptRound(nextRound, room.totalRounds)) {
        return {
          phase: 'prompting',
          round: nextRound,
          prompt: '',
          promptAuthor: null,
          order: [],
          revealIndex: 0,
          submittedCount: 0,
          phaseDuration: 0,
          phaseStartedAt: null,
          phaseEndsAt: null
        };
      }

      const usedPrompts = Array.isArray(room.usedPrompts) ? room.usedPrompts : [];
      const chosen = pickUnusedPrompt(prompts, usedPrompts);
      const answerTime = room.settings?.answerTime || DEFAULT_ANSWER_TIME;
      return {
        phase: 'answering',
        round: nextRound,
        prompt: chosen.text,
        promptAuthor: null,
        usedPrompts: [...usedPrompts, chosen.index],
        order: [],
        revealIndex: 0,
        submittedCount: 0,
        phaseDuration: answerTime,
        phaseStartedAt: getServerTimestamp(),
        phaseEndsAt: timestampAfterSeconds(answerTime)
      };
    });
  });
}

export async function selectPromptAuthor(authorUid) {
  if (!isHost() || !state.room || state.room.phase !== 'prompting' || !authorUid) return false;
  const code = state.roomCode;
  const round = state.room.round;

  return withTransitionLock(`${code}:promptAuthor:${round}:${authorUid}`, async () => {
    return runRoomTransaction(code, (room) => {
      if (room.host !== state.uid || room.phase !== 'prompting' || room.round !== round) {
        return null;
      }
      return { promptAuthor: authorUid };
    });
  });
}

export async function clearPromptAuthor() {
  if (!isHost() || !state.room || state.room.phase !== 'prompting') return false;
  const code = state.roomCode;
  const round = state.room.round;

  return withTransitionLock(`${code}:promptAuthorClear:${round}`, async () => {
    return runRoomTransaction(code, (room) => {
      if (room.host !== state.uid || room.phase !== 'prompting' || room.round !== round) {
        return null;
      }
      return { promptAuthor: null };
    });
  });
}

export async function useRandomPromptInstead() {
  if (!isHost() || !state.room || state.room.phase !== 'prompting') return false;
  const code = state.roomCode;
  const round = state.room.round;
  const lang = normalizeLanguage(state.room.settings?.language);

  return withTransitionLock(`${code}:randomPrompt:${round}`, async () => {
    const prompts = await loadPrompts(lang);
    return runRoomTransaction(code, (room) => {
      if (room.host !== state.uid || room.phase !== 'prompting' || room.round !== round) {
        return null;
      }
      const usedPrompts = Array.isArray(room.usedPrompts) ? room.usedPrompts : [];
      const chosen = pickUnusedPrompt(prompts, usedPrompts);
      const answerTime = room.settings?.answerTime || DEFAULT_ANSWER_TIME;
      return {
        phase: 'answering',
        prompt: chosen.text,
        promptAuthor: null,
        usedPrompts: [...usedPrompts, chosen.index],
        order: [],
        revealIndex: 0,
        submittedCount: 0,
        phaseDuration: answerTime,
        phaseStartedAt: getServerTimestamp(),
        phaseEndsAt: timestampAfterSeconds(answerTime)
      };
    });
  });
}

export async function advanceAwardStep() {
  if (!isHost() || !state.room || state.room.phase !== 'awards') return false;
  const code = state.roomCode;
  const currentIdx = state.room.awardIndex || 0;

  return withTransitionLock(`${code}:awards:${currentIdx}`, async () => {
    return runRoomTransaction(code, (room) => {
      if (
        room.host !== state.uid ||
        room.phase !== 'awards' ||
        (room.awardIndex || 0) !== currentIdx
      ) {
        return null;
      }

      const awards = Array.isArray(room.awards) ? room.awards : [];
      if (currentIdx < awards.length - 1) {
        return {
          awardIndex: currentIdx + 1,
          phaseDuration: 0,
          phaseStartedAt: null,
          phaseEndsAt: null
        };
      }

      return {
        phase: 'final',
        phaseDuration: 0,
        phaseStartedAt: null,
        phaseEndsAt: null
      };
    });
  });
}

export async function endGameEarly() {
  if (!isHost() || !state.room) return false;
  const code = state.roomCode;
  return withTransitionLock(`${code}:end`, async () => {
    return runRoomTransaction(code, (room) => {
      if (room.host !== state.uid || room.phase === 'awards' || room.phase === 'final') return null;
      return {
        phase: 'final',
        awards: [],
        awardIndex: 0,
        phaseDuration: 0,
        phaseStartedAt: null,
        phaseEndsAt: null
      };
    });
  });
}

export async function playAgainAsHost(onRoomError) {
  if (!isHost() || !state.room) return null;
  const oldCode = state.roomCode;
  const oldRoom = state.room;
  const me = getMe() || loadSavedProfile();

  const created = await createRoom({
    hostUid: state.uid,
    playerName: me.name || t('player.hostFallback'),
    avatar: ACTIVE_AVATAR_IDS.includes(me.avatar) ? me.avatar : ACTIVE_AVATAR_IDS[0],
    totalRounds: oldRoom.totalRounds,
    settings: {
      answerTime: oldRoom.settings?.answerTime ?? DEFAULT_ANSWER_TIME,
      guessTime: oldRoom.settings?.guessTime ?? DEFAULT_GUESS_TIME,
      language: normalizeLanguage(oldRoom.settings?.language)
    },
    excludeCode: oldCode
  });

  await updateRoomFields(oldCode, { nextRoom: created.code });
  enterRoom(created.code, onRoomError, {
    initialRoom: created.room,
    initialPlayers: created.players
  });
  return created.code;
}
