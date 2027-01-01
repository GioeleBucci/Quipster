import {
  ACTIVE_AVATAR_IDS,
  DEFAULT_LANGUAGE,
  normalizeRoomCode,
  STORAGE_KEYS
} from './constants.js';
import { normalizeLanguage, setActiveLanguage, t } from './i18n.js';

const listeners = new Set();
let unsubRoom = null;
let unsubPlayers = null;
let enterSessionSeq = 0;
let firebaseModulePromise = null;
let authReadyPromise = null;
let beforeLeaveHook = null;
let leavingRoom = false;
const promptsCache = new Map();

export function setBeforeLeaveHook(fn) {
  beforeLeaveHook = typeof fn === 'function' ? fn : null;
}

export function loadFirebase() {
  if (!firebaseModulePromise) {
    firebaseModulePromise = import('./firebase.js').catch((err) => {
      firebaseModulePromise = null;
      throw err;
    });
  }
  return firebaseModulePromise;
}

export function startBackgroundAuth() {
  if (!authReadyPromise) {
    authReadyPromise = loadFirebase()
      .then((fb) => fb.ensureSignedIn())
      .then((user) => {
        state.uid = user.uid;
        return user;
      })
      .catch((err) => {
        authReadyPromise = null;
        throw err;
      });
  }
  return authReadyPromise;
}

export const state = {
  uid: null,
  roomCode: null,
  room: null,
  players: [],
  playersByUid: new Map(),
  playersLoaded: false,
  preferredLanguage: DEFAULT_LANGUAGE,
  // Per-round cached client data (loaded once per phase via getDocs/getDoc).
  roundData: {
    round: 0,
    answersLoaded: false,
    answers: [],
    answersById: new Map(),
    myAnswerId: null,
    myAnswerSubmitted: false,
    myGuessSubmitted: false,
    revealLoaded: false,
    authors: [],
    authorsByAnswerId: new Map(),
    authorsByUid: new Map(),
    guesses: [],
    guessesByUid: new Map()
  },
  // Host-only live counts (only populated while acting as host).
  hostCounts: {
    round: 0,
    answers: 0,
    guesses: 0
  },
  prefillJoinCode: '',
  autoJoiningNextRoom: false,
  landingSubmitting: false
};

export function subscribeState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyState(reason = 'update') {
  for (const fn of listeners) {
    fn(state, reason);
  }
}

export function isHost() {
  return Boolean(state.uid && state.room && state.room.host === state.uid);
}

export function getMe() {
  return state.uid ? state.playersByUid.get(state.uid) || null : null;
}

export function resetRoundData(round = 0) {
  state.roundData = {
    round,
    answersLoaded: false,
    answers: [],
    answersById: new Map(),
    myAnswerId: null,
    myAnswerSubmitted: false,
    myGuessSubmitted: false,
    revealLoaded: false,
    authors: [],
    authorsByAnswerId: new Map(),
    authorsByUid: new Map(),
    guesses: [],
    guessesByUid: new Map()
  };
}

export function setPreferredLanguage(lang) {
  const clean = normalizeLanguage(lang);
  state.preferredLanguage = clean;
  if (!state.room) {
    setActiveLanguage(clean);
  }
  notifyState('language');
}

export async function loadPrompts(lang = DEFAULT_LANGUAGE) {
  const cleanLang = normalizeLanguage(lang);
  if (promptsCache.has(cleanLang)) return promptsCache.get(cleanLang);

  const file = cleanLang === 'it' ? 'prompts.it.json' : 'prompts.json';
  const res = await fetch(file);
  if (!res.ok) throw new Error(`Failed to load ${file}`);
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error(`${file} is empty or invalid`);
  }
  promptsCache.set(cleanLang, data);
  return data;
}

export function getHashRoomCode() {
  const raw = window.location.hash.replace(/^#\/?/, '');
  if (raw.toLowerCase().startsWith('animations')) return '';
  const code = normalizeRoomCode(raw);
  return code.length === 4 ? code : '';
}

export function setHashRoomCode(code) {
  const target = code ? `#${code}` : '#/';
  if (window.location.hash !== target) {
    window.history.replaceState(null, '', target);
  }
}

export function savePlayerProfile(name, avatar) {
  localStorage.setItem(STORAGE_KEYS.PLAYER_NAME, name);
  localStorage.setItem(STORAGE_KEYS.PLAYER_AVATAR, String(avatar));
}

export function loadSavedProfile() {
  const name = localStorage.getItem(STORAGE_KEYS.PLAYER_NAME) || '';
  const rawAvatar = Number.parseInt(localStorage.getItem(STORAGE_KEYS.PLAYER_AVATAR) || '', 10);
  const avatar = ACTIVE_AVATAR_IDS.includes(rawAvatar)
    ? rawAvatar
    : ACTIVE_AVATAR_IDS[Math.floor(Math.random() * ACTIVE_AVATAR_IDS.length)];
  return { name, avatar };
}

export function detachRoomListeners() {
  enterSessionSeq += 1;
  if (unsubRoom) {
    unsubRoom();
    unsubRoom = null;
  }
  if (unsubPlayers) {
    unsubPlayers();
    unsubPlayers = null;
  }
}

export function leaveRoomLocal() {
  detachRoomListeners();
  state.roomCode = null;
  state.room = null;
  state.players = [];
  state.playersByUid = new Map();
  state.playersLoaded = false;
  state.autoJoiningNextRoom = false;
  resetRoundData(0);
  setActiveLanguage(state.preferredLanguage);
  localStorage.removeItem(STORAGE_KEYS.LAST_ROOM);
  setHashRoomCode('');
  notifyState('leave');
}

export async function leaveRoom() {
  if (leavingRoom) return;
  const code = state.roomCode;
  const uid = state.uid;
  const room = state.room;
  if (!code) {
    leaveRoomLocal();
    return;
  }

  const wasHost = Boolean(uid && room && room.host === uid);
  const phase = room?.phase || 'lobby';

  leavingRoom = true;
  if (beforeLeaveHook) {
    try {
      beforeLeaveHook();
    } catch {
      // Ignore cleanup errors.
    }
  }
  detachRoomListeners();

  try {
    if (uid) {
      const { leaveRoomInFirestore } = await loadFirebase();
      await leaveRoomInFirestore({ code, uid, isCurrentHost: wasHost, phase });
    }
  } catch (err) {
    console.warn('Could not remove player from Firestore on room exit:', err);
  } finally {
    leavingRoom = false;
    leaveRoomLocal();
  }
}

export function enterRoom(code, onRoomError, { initialRoom = null, initialPlayers = null } = {}) {
  detachRoomListeners();
  const sessionSeq = enterSessionSeq;

  state.roomCode = code;
  state.room = initialRoom || null;
  state.players = Array.isArray(initialPlayers) ? initialPlayers : [];
  state.playersByUid = new Map(state.players.map((p) => [p.uid, p]));
  state.playersLoaded = Array.isArray(initialPlayers);
  state.autoJoiningNextRoom = false;
  resetRoundData(initialRoom?.round || 0);

  if (initialRoom) {
    setActiveLanguage(initialRoom.settings?.language || DEFAULT_LANGUAGE);
  }

  localStorage.setItem(STORAGE_KEYS.LAST_ROOM, code);
  setHashRoomCode(code);

  // Render immediately when seeded with optimistic room/player data (or show joining state).
  notifyState(initialRoom ? 'phase' : 'enter');

  loadFirebase()
    .then(({ subscribePlayers, subscribeRoom }) => {
      if (sessionSeq !== enterSessionSeq || state.roomCode !== code) return;

      unsubRoom = subscribeRoom(
        code,
        (room) => {
          if (sessionSeq !== enterSessionSeq) return;
          if (!room) {
            leaveRoomLocal();
            if (onRoomError) onRoomError(t('app.roomGone'));
            return;
          }

          const prevPhase = state.room?.phase;
          const prevRound = state.room?.round;
          const prevReveal = state.room?.revealIndex;
          const prevAward = state.room?.awardIndex;

          if (prevRound !== room.round) {
            resetRoundData(room.round);
          }

          state.room = room;
          setActiveLanguage(room.settings?.language || DEFAULT_LANGUAGE);

          const reason =
            prevPhase !== room.phase
              ? 'phase'
              : prevRound !== room.round
                ? 'round'
                : prevReveal !== room.revealIndex
                  ? 'reveal'
                  : prevAward !== room.awardIndex
                    ? 'award'
                    : 'room';

          notifyState(reason);
        },
        (err) => {
          if (sessionSeq !== enterSessionSeq) return;
          if (onRoomError) onRoomError(err?.message || t('app.roomLost'));
        }
      );

      unsubPlayers = subscribePlayers(
        code,
        (players) => {
          if (sessionSeq !== enterSessionSeq) return;
          state.players = players;
          state.playersByUid = new Map(players.map((p) => [p.uid, p]));
          state.playersLoaded = true;
          notifyState('players');
        },
        (err) => {
          if (sessionSeq !== enterSessionSeq) return;
          if (onRoomError) onRoomError(err?.message || t('app.playersSyncErr'));
        }
      );
    })
    .catch((err) => {
      if (sessionSeq !== enterSessionSeq) return;
      if (onRoomError) onRoomError(err?.message || t('app.roomLost'));
    });
}

export function getReconnectCandidate() {
  const hashCode = getHashRoomCode();
  const savedCode = normalizeRoomCode(localStorage.getItem(STORAGE_KEYS.LAST_ROOM) || '');
  return {
    hashCode,
    savedCode,
    candidate: hashCode || savedCode
  };
}

/**
 * Attempt automatic reconnect using URL hash or last saved room code.
 * Only rejoins automatically if players/{uid} already exists in that room.
 */
export async function tryAutoReconnect(uid, onRoomError) {
  const { hashCode, savedCode, candidate } = getReconnectCandidate();

  if (!candidate || candidate.length !== 4) {
    return false;
  }

  const { getOwnPlayerDoc, getRoomOnce, wasJustCreatedAnonymousUser } = await loadFirebase();

  // A freshly minted anonymous UID cannot already belong to any existing room.
  if (wasJustCreatedAnonymousUser()) {
    if (hashCode) {
      state.prefillJoinCode = hashCode;
    }
    if (savedCode === candidate) {
      localStorage.removeItem(STORAGE_KEYS.LAST_ROOM);
    }
    return false;
  }

  const [membership, room] = await Promise.all([
    getOwnPlayerDoc(candidate, uid),
    getRoomOnce(candidate)
  ]);

  if (state.roomCode || state.landingSubmitting) {
    return Boolean(state.roomCode);
  }

  if (membership && room) {
    enterRoom(candidate, onRoomError, { initialRoom: room });
    return true;
  }

  // Not yet a player: if they came from a #CODE invite link, pre-fill the join form.
  if (hashCode) {
    state.prefillJoinCode = hashCode;
  }
  if (savedCode === candidate) {
    localStorage.removeItem(STORAGE_KEYS.LAST_ROOM);
  }
  return false;
}

/**
 * Automatically follow room.nextRoom when the host clicks "Play Again".
 */
export async function followNextRoom(nextCode, onRoomError) {
  if (!nextCode || state.autoJoiningNextRoom || nextCode === state.roomCode) return;
  state.autoJoiningNextRoom = true;

  const me = getMe() || loadSavedProfile();
  const name = me.name || t('player.playerFallback');
  const avatar = ACTIVE_AVATAR_IDS.includes(me.avatar) ? me.avatar : ACTIVE_AVATAR_IDS[0];

  try {
    const { joinRoom } = await loadFirebase();
    const result = await joinRoom({
      code: nextCode,
      uid: state.uid,
      playerName: name,
      avatar
    });
    enterRoom(nextCode, onRoomError, { initialRoom: result.room });
  } catch (err) {
    state.autoJoiningNextRoom = false;
    if (onRoomError) onRoomError(err?.message || t('app.autoJoinErr'));
  }
}
