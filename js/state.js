import { STORAGE_KEYS } from './constants.js';
import {
  getOwnPlayerDoc,
  joinRoom,
  normalizeRoomCode,
  subscribePlayers,
  subscribeRoom
} from './firebase.js';

const listeners = new Set();
let unsubRoom = null;
let unsubPlayers = null;
let promptsCache = null;

export const state = {
  uid: null,
  roomCode: null,
  room: null,
  players: [],
  playersByUid: new Map(),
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
    authorsByAnswerId: new Map(),
    authorsByUid: new Map(),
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
    authorsByAnswerId: new Map(),
    authorsByUid: new Map(),
    guessesByUid: new Map()
  };
}

export async function loadPrompts() {
  if (promptsCache) return promptsCache;
  const res = await fetch('prompts.json');
  if (!res.ok) throw new Error('Failed to load prompts.json');
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('prompts.json is empty or invalid');
  }
  promptsCache = data;
  return promptsCache;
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
  const avatar = Number.isInteger(rawAvatar) && rawAvatar >= 0 && rawAvatar < 12
    ? rawAvatar
    : Math.floor(Math.random() * 12);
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
        if (onRoomError) onRoomError('Room no longer exists.');
        return;
      }

      const prevPhase = state.room?.phase;
      const prevRound = state.room?.round;
      const prevReveal = state.room?.revealIndex;

      if (prevRound !== room.round) {
        resetRoundData(room.round);
      }

      state.room = room;

      const reason =
        prevPhase !== room.phase
          ? 'phase'
          : prevRound !== room.round
            ? 'round'
            : prevReveal !== room.revealIndex
              ? 'reveal'
              : 'room';

      notifyState(reason);
    },
    (err) => {
      if (onRoomError) onRoomError(err?.message || 'Connection to room lost.');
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
      if (onRoomError) onRoomError(err?.message || 'Could not sync player list.');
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
  const name = me.name || 'Player';
  const avatar = Number.isInteger(me.avatar) ? me.avatar : 0;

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
    if (onRoomError) onRoomError(err?.message || 'Could not join the new room automatically.');
  }
}
