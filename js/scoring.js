import {
  MAX_SPEED_BONUS_PER_MATCH,
  POINTS_PER_CORRECT_GUESS,
  SCORE_ROUNDING_UNIT
} from './constants.js';

/**
 * Normalize a Firestore Timestamp, plain {seconds, nanoseconds}, or numeric ms into epoch ms.
 */
export function toMillis(ts) {
  if (ts === null || ts === undefined) return null;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') {
    return ts.seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1e6);
  }
  return null;
}

/**
 * Pure deterministic round scoring (shared by host transaction & reveal view).
 *
 * Rules:
 * - Base: `basePointsPerMatch` pts per valid correct match (100 normally, 200 on the final round;
 *   ignores self-answer/self-guess, each target used once).
 * - Speed rank: players with >= 1 correct match and a valid submittedAt timestamp are ranked
 *   fastest-first (1..N). Exact timestamp ties share the same competition rank (1, 1, 3).
 * - Speed bonus: out of N room players, rank r < N earns up to +30 pts per correct match
 *   scaled linearly down to 0 for last place (rank = N), rounded to the nearest 10:
 *     10 * Math.round((3 * correct * (N - rank)) / (N - 1))
 *   The speed bonus is NOT affected by the final-round base multiplier.
 *   Pure nearest-10 rounding (no artificial floor). Timeouts & 0-correct get 0.
 */
export function computeRoundScoring({
  authors,
  guesses,
  validAnswerIds,
  playerCount,
  basePointsPerMatch = POINTS_PER_CORRECT_GUESS
}) {
  const safeBasePoints =
    typeof basePointsPerMatch === 'number' && basePointsPerMatch > 0
      ? basePointsPerMatch
      : POINTS_PER_CORRECT_GUESS;
  const validSet = new Set(validAnswerIds || []);
  const authorByAnswer = new Map();
  for (const a of authors || []) {
    if (a.answerId && a.uid) {
      authorByAnswer.set(a.answerId, a.uid);
    }
  }

  const perCardWinners = new Map();
  for (const ansId of validSet) {
    perCardWinners.set(ansId, new Set());
  }

  const correctByUid = new Map();
  const baseByUid = new Map();
  const speedRankByUid = new Map();
  const speedBonusByUid = new Map();
  const totalEarnedByUid = new Map();

  const speedCandidates = [];

  for (const gDoc of guesses || []) {
    const guesserUid = gDoc.uid;
    if (!guesserUid) continue;
    const guessMap = gDoc.guesses && typeof gDoc.guesses === 'object' ? gDoc.guesses : {};
    const usedTargets = new Set();
    let correct = 0;

    for (const [answerId, guessedUid] of Object.entries(guessMap)) {
      if (!validSet.has(answerId)) continue;
      if (typeof guessedUid !== 'string' || !guessedUid) continue;
      const realAuthor = authorByAnswer.get(answerId);
      if (!realAuthor) continue;
      // Never allow scoring on your own answer or assigning yourself.
      if (realAuthor === guesserUid || guessedUid === guesserUid) continue;
      // Enforce each guessed player used at most once.
      if (usedTargets.has(guessedUid)) continue;
      usedTargets.add(guessedUid);

      if (realAuthor === guessedUid) {
        correct += 1;
        perCardWinners.get(answerId)?.add(guesserUid);
      }
    }

    correctByUid.set(guesserUid, correct);
    baseByUid.set(guesserUid, correct * safeBasePoints);

    const submittedAtMs = toMillis(gDoc.submittedAt);
    if (correct >= 1 && submittedAtMs !== null) {
      speedCandidates.push({ uid: guesserUid, submittedAtMs });
    }
  }

  const totalPlayers = Math.max(
    Number.isInteger(playerCount) ? playerCount : 0,
    authorByAnswer.size,
    correctByUid.size
  );

  // Rank eligible players fastest-first; exact timestamp ties share competition rank.
  speedCandidates.sort((a, b) => a.submittedAtMs - b.submittedAtMs || a.uid.localeCompare(b.uid));
  let prevMs = null;
  let prevRank = 0;
  for (let i = 0; i < speedCandidates.length; i++) {
    const entry = speedCandidates[i];
    const rank = i > 0 && entry.submittedAtMs === prevMs ? prevRank : i + 1;
    prevMs = entry.submittedAtMs;
    prevRank = rank;
    speedRankByUid.set(entry.uid, rank);
  }

  for (const [uid, correct] of correctByUid.entries()) {
    const base = baseByUid.get(uid) || 0;
    const rank = speedRankByUid.get(uid) ?? null;
    let speedBonus = 0;

    if (correct >= 1 && rank !== null && totalPlayers > 1 && rank < totalPlayers) {
      const rawBonus =
        (MAX_SPEED_BONUS_PER_MATCH * correct * (totalPlayers - rank)) / (totalPlayers - 1);
      speedBonus = SCORE_ROUNDING_UNIT * Math.round(rawBonus / SCORE_ROUNDING_UNIT);
    }

    speedBonusByUid.set(uid, speedBonus);
    totalEarnedByUid.set(uid, base + speedBonus);
  }

  return {
    perCardWinners,
    correctByUid,
    baseByUid,
    speedRankByUid,
    speedBonusByUid,
    totalEarnedByUid
  };
}

/**
 * Compute per-step reveal scores without spoiling unrevealed cards OR the round's speed bonuses.
 */
export function computeRevealState({
  authors,
  guesses,
  order,
  players,
  roomScores,
  revealIndex,
  basePointsPerMatch = POINTS_PER_CORRECT_GUESS
}) {
  const safeBasePoints =
    typeof basePointsPerMatch === 'number' && basePointsPerMatch > 0
      ? basePointsPerMatch
      : POINTS_PER_CORRECT_GUESS;
  const safeOrder = Array.isArray(order) ? order : [];
  const playerList = Array.isArray(players) ? players : [];
  const scoring = computeRoundScoring({
    authors,
    guesses,
    validAnswerIds: safeOrder,
    playerCount: playerList.length,
    basePointsPerMatch: safeBasePoints
  });

  const isScoreboardStep = safeOrder.length === 0 || revealIndex >= safeOrder.length;
  const unrevealedCardPoints = new Map();
  const currentCardPoints = new Map();

  if (!isScoreboardStep) {
    for (let cardIdx = 0; cardIdx < safeOrder.length; cardIdx++) {
      const ansId = safeOrder[cardIdx];
      const winners = scoring.perCardWinners.get(ansId);
      if (!winners) continue;
      for (const uid of winners) {
        if (cardIdx > revealIndex) {
          unrevealedCardPoints.set(
            uid,
            (unrevealedCardPoints.get(uid) || 0) + safeBasePoints
          );
        } else if (cardIdx === revealIndex) {
          currentCardPoints.set(
            uid,
            (currentCardPoints.get(uid) || 0) + safeBasePoints
          );
        }
      }
    }
  }

  const scoresAfter = new Map();
  const scoresBefore = new Map();

  for (const p of playerList) {
    const total = roomScores?.[p.uid] ?? 0;
    const hiddenSpeed = isScoreboardStep ? 0 : scoring.speedBonusByUid.get(p.uid) || 0;
    const hiddenCards = unrevealedCardPoints.get(p.uid) || 0;
    const after = Math.max(0, total - hiddenCards - hiddenSpeed);
    const before = Math.max(0, after - (currentCardPoints.get(p.uid) || 0));
    scoresAfter.set(p.uid, after);
    scoresBefore.set(p.uid, before);
  }

  return {
    perCardWinners: scoring.perCardWinners,
    scoresBefore,
    scoresAfter,
    currentCardPoints,
    baseByUid: scoring.baseByUid,
    roundEarned: scoring.totalEarnedByUid,
    speedRankByUid: scoring.speedRankByUid,
    speedBonusByUid: scoring.speedBonusByUid
  };
}
