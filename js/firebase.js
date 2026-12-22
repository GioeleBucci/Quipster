import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js';

import { firebaseConfig, recaptchaEnterpriseSiteKey } from '../firebase-config.js';
import {
  DEFAULT_ANSWER_TIME,
  DEFAULT_GUESS_TIME,
  DEFAULT_ROUNDS,
  MAX_PLAYERS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH
} from './constants.js';

let app = null;
let auth = null;
let db = null;

export class GameError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GameError';
    this.code = code;
  }
}

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig &&
    firebaseConfig.apiKey &&
    firebaseConfig.apiKey !== 'YOUR_API_KEY' &&
    firebaseConfig.projectId &&
    firebaseConfig.projectId !== 'YOUR_PROJECT_ID'
  );
}

export function initFirebase() {
  if (app) return { app, auth, db };

  app = initializeApp(firebaseConfig);

  const hasAppCheckKey = Boolean(
    recaptchaEnterpriseSiteKey &&
    recaptchaEnterpriseSiteKey !== 'YOUR_RECAPTCHA_ENTERPRISE_SITE_KEY'
  );

  if (hasAppCheckKey) {
    const isLocalhost = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
    if (isLocalhost) {
      // Generates a local debug token in the browser console to register in Firebase Console.
      self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(recaptchaEnterpriseSiteKey),
      isTokenAutoRefreshEnabled: true
    });
  }

  auth = getAuth(app);
  db = getFirestore(app);
  return { app, auth, db };
}

export function getDb() {
  if (!db) throw new Error('Firebase has not been initialized.');
  return db;
}

export function ensureSignedIn() {
  initFirebase();
  return new Promise((resolve, reject) => {
    const unsub = onAuthStateChanged(
      auth,
      async (user) => {
        unsub();
        if (user) {
          resolve(user);
          return;
        }
        try {
          const cred = await signInAnonymously(auth);
          resolve(cred.user);
        } catch (err) {
          reject(err);
        }
      },
      (err) => {
        unsub();
        reject(err);
      }
    );
  });
}

export function generateRoomCode() {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

export function normalizeRoomCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, ROOM_CODE_LENGTH);
}

export function roomDocRef(code) {
  return doc(getDb(), 'rooms', code);
}

export function playersColRef(code) {
  return collection(getDb(), 'rooms', code, 'players');
}

export function playerDocRef(code, uid) {
  return doc(getDb(), 'rooms', code, 'players', uid);
}

export function answersColRef(code) {
  return collection(getDb(), 'rooms', code, 'answers');
}

export function authorsColRef(code) {
  return collection(getDb(), 'rooms', code, 'authors');
}

export function guessesColRef(code) {
  return collection(getDb(), 'rooms', code, 'guesses');
}

export async function getRoomOnce(code) {
  const snap = await getDoc(roomDocRef(code));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// Non-players receive permission-denied on subcollections, which we treat as "not a member".
export async function getOwnPlayerDoc(code, uid) {
  try {
    const snap = await getDoc(playerDocRef(code, uid));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  } catch (err) {
    if (err && err.code === 'permission-denied') return null;
    throw err;
  }
}

export async function createRoom({
  hostUid,
  playerName,
  avatar,
  totalRounds = DEFAULT_ROUNDS,
  settings = {
    answerTime: DEFAULT_ANSWER_TIME,
    guessTime: DEFAULT_GUESS_TIME
  }
}) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = generateRoomCode();
    const ref = roomDocRef(code);
    const existing = await getDoc(ref);
    if (existing.exists()) continue;

    const batch = writeBatch(getDb());
    batch.set(ref, {
      host: hostUid,
      phase: 'lobby',
      round: 0,
      totalRounds,
      prompt: '',
      usedPrompts: [],
      order: [],
      revealIndex: 0,
      phaseEndsAt: null,
      phaseDuration: 0,
      scores: { [hostUid]: 0 },
      settings: {
        answerTime: settings.answerTime ?? DEFAULT_ANSWER_TIME,
        guessTime: settings.guessTime ?? DEFAULT_GUESS_TIME
      },
      nextRoom: null
    });
    batch.set(playerDocRef(code, hostUid), {
      name: playerName,
      avatar
    });
    await batch.commit();
    return code;
  }
  throw new GameError('room-collision', 'Could not allocate a fresh room code. Try again.');
}

export async function joinRoom({ code, uid, playerName, avatar }) {
  const cleanCode = normalizeRoomCode(code);
  if (cleanCode.length !== ROOM_CODE_LENGTH) {
    throw new GameError('invalid-code', 'Room codes are 4 letters (like WXYZ).');
  }

  const room = await getRoomOnce(cleanCode);
  if (!room) {
    throw new GameError('not-found', `Room "${cleanCode}" doesn't exist. Double-check the code!`);
  }

  // Returning players can always rejoin a room they are already in.
  const existingPlayer = await getOwnPlayerDoc(cleanCode, uid);
  if (existingPlayer) {
    return { code: cleanCode, room, rejoined: true };
  }

  if (room.phase !== 'lobby') {
    throw new GameError('already-started', 'That game has already started — wait for the next one!');
  }

  const knownPlayerCount = Object.keys(room.scores || {}).length;
  if (knownPlayerCount >= MAX_PLAYERS) {
    throw new GameError('room-full', `Room "${cleanCode}" is full (${MAX_PLAYERS}/${MAX_PLAYERS} players).`);
  }

  try {
    await setDoc(playerDocRef(cleanCode, uid), {
      name: playerName,
      avatar
    });
  } catch (err) {
    if (err && err.code === 'permission-denied') {
      throw new GameError('already-started', 'Could not join — the game may have just started.');
    }
    throw err;
  }

  return { code: cleanCode, room, rejoined: false };
}

export async function updatePlayerAvatar(code, uid, avatar) {
  await updateDoc(playerDocRef(code, uid), { avatar });
}

export function subscribeRoom(code, onData, onError) {
  return onSnapshot(
    roomDocRef(code),
    (snap) => {
      onData(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    },
    onError
  );
}

export function subscribePlayers(code, onData, onError) {
  return onSnapshot(
    playersColRef(code),
    (snap) => {
      const players = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
      players.sort((a, b) => a.name.localeCompare(b.name) || a.uid.localeCompare(b.uid));
      onData(players);
    },
    onError
  );
}

// Host-only live listeners during answering & guessing.
export function subscribeRoundAnswers(code, round, onData, onError) {
  const q = query(answersColRef(code), where('round', '==', round));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    },
    onError
  );
}

export function subscribeRoundAuthors(code, round, onData, onError) {
  const prefix = `${round}_`;
  const q = query(
    authorsColRef(code),
    where(documentId(), '>=', prefix),
    where(documentId(), '<', `${prefix}\uf8ff`)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, uid: d.id.slice(prefix.length), ...d.data() })));
    },
    onError
  );
}

export function subscribeRoundGuesses(code, round, onData, onError) {
  const q = query(guessesColRef(code), where('round', '==', round));
  return onSnapshot(
    q,
    (snap) => {
      const prefix = `${round}_`;
      onData(snap.docs.map((d) => ({ id: d.id, uid: d.id.slice(prefix.length), ...d.data() })));
    },
    onError
  );
}

// Atomic answer + author write in ONE writeBatch (enforced by firestore.rules).
export async function submitAnswerBatch({ code, uid, round, text }) {
  const answerRef = doc(answersColRef(code));
  const authorRef = doc(authorsColRef(code), `${round}_${uid}`);

  const batch = writeBatch(getDb());
  batch.set(answerRef, { round, text });
  batch.set(authorRef, { answerId: answerRef.id });
  await batch.commit();
  return answerRef.id;
}

export async function submitGuesses({ code, uid, round, guesses }) {
  const guessRef = doc(guessesColRef(code), `${round}_${uid}`);
  await setDoc(guessRef, { round, guesses });
}

// One-shot reads for non-host players to stay well within free Spark quotas.
export async function fetchRoundAnswers(code, round) {
  const q = query(answersColRef(code), where('round', '==', round));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function fetchOwnAuthorDoc(code, round, uid) {
  const snap = await getDoc(doc(authorsColRef(code), `${round}_${uid}`));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function fetchOwnGuessDoc(code, round, uid) {
  const snap = await getDoc(doc(guessesColRef(code), `${round}_${uid}`));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function fetchRoundAuthors(code, round) {
  const prefix = `${round}_`;
  const q = query(
    authorsColRef(code),
    where(documentId(), '>=', prefix),
    where(documentId(), '<', `${prefix}\uf8ff`)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, uid: d.id.slice(prefix.length), ...d.data() }));
}

export async function fetchRoundGuesses(code, round) {
  const q = query(guessesColRef(code), where('round', '==', round));
  const snap = await getDocs(q);
  const prefix = `${round}_`;
  return snap.docs.map((d) => ({ id: d.id, uid: d.id.slice(prefix.length), ...d.data() }));
}

export async function updateRoomFields(code, fields) {
  await updateDoc(roomDocRef(code), fields);
}

export async function runRoomTransaction(code, updater) {
  const ref = roomDocRef(code);
  return runTransaction(getDb(), async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return false;
    const room = { id: snap.id, ...snap.data() };
    const patch = updater(room);
    if (!patch) return false;
    tx.update(ref, patch);
    return true;
  });
}

export async function takeOverHost(code, uid) {
  await updateDoc(roomDocRef(code), { host: uid });
}

export function timestampAfterSeconds(seconds) {
  return Timestamp.fromMillis(Date.now() + seconds * 1000);
}

export function timestampToMillis(ts) {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1e6);
  return null;
}
