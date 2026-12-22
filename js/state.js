import { ACTIVE_AVATAR_IDS, DEFAULT_LANGUAGE, STORAGE_KEYS } from './constants.js';
import {
  getOwnPlayerDoc,
  joinRoom,
  normalizeRoomCode,
  subscribePlayers,
  subscribeRoom
} from './firebase.js';
import { normalizeLanguage, setActiveLanguage, t } from './i18n.js';

const listeners = new Set();
let unsubRoom = null;
let unsubPlayers = null;
const promptsCache = new Map();

export const state = {
  uid: null,
  roomCode: null,
  room: null,
  players: [],
  playersByUid: new Map(),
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
  autoJoiningNextRoom: false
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
  state.autoJoiningNextRoom = false;
  resetRoundData(0);
  setActiveLanguage(state.preferredLanguage);
  localStorage.removeItem(STORAGE_KEYS.LAST_ROOM);
  setHashRoomCode('');
  notifyState('leave');
}

export function enterRoom(code, onRoomError) {
  detachRoomListeners();
  state.roomCode = code;
  state.room = null;
  state.players = [];
  state.playersByUid = new Map();
  state.autoJoiningNextRoom = false;
  resetRoundData(0);

  localStorage.setItem(STORAGE_KEYS.LAST_ROOM, code);
  setHashRoomCode(code);

  unsubRoom = subscribeRoom(
    code,
    (room) => {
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
      if (onRoomError) onRoomError(err?.message || t('app.roomLost'));
    }
  );

  unsubPlayers = subscribePlayers(
    code,
    (players) => {
      state.players = players;
      state.playersByUid = new Map(players.map((p) => [p.uid, p]));
      notifyState('players');
    },
    (err) => {
      if (onRoomError) onRoomError(err?.message || t('app.playersSyncErr'));
    }
  );
}

/**
 * Attempt automatic reconnect using URL hash or last saved room code.
 * Only rejoins automatically if players/{uid} already exists in that room.
 */
export async function tryAutoReconnect(uid, onRoomError) {
  const hashCode = getHashRoomCode();
  const savedCode = normalizeRoomCode(localStorage.getItem(STORAGE_KEYS.LAST_ROOM) || '');
  const candidate = hashCode || savedCode;

  if (!candidate || candidate.length !== 4) {
    return false;
  }

  const membership = await getOwnPlayerDoc(candidate, uid);
  if (membership) {
    enterRoom(candidate, onRoomError);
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
    await joinRoom({
      code: nextCode,
      uid: state.uid,
      playerName: name,
      avatar
    });
    enterRoom(nextCode, onRoomError);
  } catch (err) {
    state.autoJoiningNextRoom = false;
    if (onRoomError) onRoomError(err?.message || t('app.autoJoinErr'));
  }
}
