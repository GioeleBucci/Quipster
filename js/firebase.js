import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

import { firebaseConfig, recaptchaEnterpriseSiteKey } from '../firebase-config.js';
import {
  DEFAULT_ANSWER_TIME,
  DEFAULT_GUESS_TIME,
  DEFAULT_LANGUAGE,
  DEFAULT_ROUNDS,
  MAX_PLAYERS,
  normalizeRoomCode,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  timestampToMillis
} from './constants.js';
import { normalizeLanguage, t } from './i18n.js';

export { normalizeRoomCode, timestampToMillis };

let app = null;
let auth = null;
let db = null;
let appCheckInitPromise = null;
let authPromise = null;
let signedInWasNew = false;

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

  if (hasAppCheckKey && !appCheckInitPromise) {
    const isLocalhost = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
    if (isLocalhost) {
      // Generates a local debug token in the browser console to register in Firebase Console.
      self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
    // Load the App Check SDK only when a real reCAPTCHA Enterprise key is configured.
    appCheckInitPromise = import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js')
      .then(({ initializeAppCheck, ReCaptchaEnterpriseProvider }) => {
        initializeAppCheck(app, {
          provider: new ReCaptchaEnterpriseProvider(recaptchaEnterpriseSiteKey),
          isTokenAutoRefreshEnabled: true
        });
      })
      .catch((err) => {
        console.warn('Could not initialize Firebase App Check:', err);
      });
  }

  auth = getAuth(app);
  try {
    // Auto-detect long-polling to avoid multi-second WebChannel stalls on restrictive networks.
    db = initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true
    });
  } catch (err) {
    if (err?.code === 'failed-precondition') {
      db = getFirestore(app);
    } else {
      throw err;
    }
  }
  return { app, auth, db };
}

export function getDb() {
  if (!db) throw new Error('Firebase has not been initialized.');
  return db;
}

export function wasJustCreatedAnonymousUser() {
  return signedInWasNew;
}

export function ensureSignedIn() {
  initFirebase();
  if (authPromise) return authPromise;

  authPromise = (async () => {
    if (appCheckInitPromise) {
      await appCheckInitPromise;
    }
    return new Promise((resolve, reject) => {
      const unsub = onAuthStateChanged(
        auth,
        async (user) => {
          unsub();
          if (user) {
            signedInWasNew = false;
            resolve(user);
            return;
          }
          try {
            const cred = await signInAnonymously(auth);
            signedInWasNew = true;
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
  })().catch((err) => {
    authPromise = null;
    throw err;
  });

  return authPromise;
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
    guessTime: DEFAULT_GUESS_TIME,
    language: DEFAULT_LANGUAGE
  },
  excludeCode = ''
}) {
  const roomData = {
    host: hostUid,
    phase: 'lobby',
    round: 0,
    totalRounds,
    prompt: '',
    promptAuthor: null,
    usedPrompts: [],
    order: [],
    revealIndex: 0,
    submittedCount: 0,
    phaseStartedAt: null,
    phaseEndsAt: null,
    phaseDuration: 0,
    scores: { [hostUid]: 0 },
    stats: {},
    awards: [],
    awardIndex: 0,
    settings: {
      answerTime: settings.answerTime ?? DEFAULT_ANSWER_TIME,
      guessTime: settings.guessTime ?? DEFAULT_GUESS_TIME,
      language: normalizeLanguage(settings.language)
    },
    nextRoom: null
  };
  const hostPlayer = {
    name: playerName,
    avatar
  };

  const tried = new Set();
  if (excludeCode) tried.add(excludeCode);

  for (let attempt = 0; attempt < 6; attempt++) {
    let code = generateRoomCode();
    while (tried.has(code)) {
      code = generateRoomCode();
    }
    tried.add(code);

    const ref = roomDocRef(code);
    const batch = writeBatch(getDb());
    batch.set(ref, roomData);
    batch.set(playerDocRef(code, hostUid), hostPlayer);

    try {
      await batch.commit();
      return {
        code,
        room: { id: code, ...roomData },
        players: [{ uid: hostUid, ...hostPlayer }]
      };
    } catch (err) {
      if (err?.code === 'permission-denied') {
        // Distinguish a rare 1-in-331,776 room code collision from a genuine permission error.
        const existing = await getDoc(ref).catch(() => null);
        if (existing && existing.exists()) {
          continue;
        }
      }
      throw err;
    }
  }
  throw new GameError('room-collision', t('err.roomCollision'));
}

export async function joinRoom({ code, uid, playerName, avatar }) {
  const cleanCode = normalizeRoomCode(code);
  if (cleanCode.length !== ROOM_CODE_LENGTH) {
    throw new GameError('invalid-code', t('err.invalidCode'));
  }

  // Fetch room metadata and existing player membership in parallel to save a round-trip.
  const [room, existingPlayer] = await Promise.all([
    getRoomOnce(cleanCode),
    getOwnPlayerDoc(cleanCode, uid)
  ]);
  if (!room) {
    throw new GameError('not-found', t('err.notFound', { code: cleanCode }));
  }

  // Returning players can always rejoin a room they are already in.
  if (existingPlayer) {
    return { code: cleanCode, room, rejoined: true };
  }

  if (room.phase !== 'lobby') {
    throw new GameError('already-started', t('err.alreadyStarted'));
  }

  const knownPlayerCount = Object.keys(room.scores || {}).length;
  if (knownPlayerCount >= MAX_PLAYERS) {
    throw new GameError('room-full', t('err.roomFull', { code: cleanCode, max: MAX_PLAYERS }));
  }

  try {
    await setDoc(playerDocRef(cleanCode, uid), {
      name: playerName,
      avatar
    });
  } catch (err) {
    if (err && err.code === 'permission-denied') {
      throw new GameError('already-started', t('err.joinStarted'));
    }
    throw err;
  }

  return { code: cleanCode, room, rejoined: false };
}

export async function updatePlayerAvatar(code, uid, avatar) {
  await updateDoc(playerDocRef(code, uid), { avatar });
}

/**
 * Cleanly remove the leaving player from Firestore so they never remain as a ghost.
 * If the leaving player is the current host and other players remain, atomically
 * hands off `host` to a remaining player in the same writeBatch.
 */
export async function leaveRoomInFirestore({
  code,
  uid,
  isCurrentHost = false,
  phase = 'lobby'
}) {
  if (!code || !uid) return;
  const preservePlayerDoc = phase === 'final';

  if (isCurrentHost) {
    let nextHostUid = null;
    try {
      const snap = await getDocs(playersColRef(code));
      const others = snap.docs
        .map((d) => ({ uid: d.id, ...d.data() }))
        .filter((p) => p.uid !== uid)
        .sort((a, b) => (a.name || '').localeCompare(b.name || '') || a.uid.localeCompare(b.uid));
      if (others.length > 0) {
        nextHostUid = others[0].uid;
      }
    } catch {
      // Fall through to best-effort player deletion below.
    }

    if (nextHostUid) {
      try {
        if (preservePlayerDoc) {
          await updateDoc(roomDocRef(code), { host: nextHostUid });
        } else {
          const batch = writeBatch(getDb());
          batch.update(roomDocRef(code), { host: nextHostUid });
          batch.delete(playerDocRef(code, uid));
          await batch.commit();
        }
        return;
      } catch {
        // Race with chosen next host leaving; fall through to deleting own doc.
      }
    }
  }

  if (!preservePlayerDoc) {
    await deleteDoc(playerDocRef(code, uid));
  }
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

// Atomic answer + author + room submittedCount increment in ONE writeBatch (enforced by firestore.rules).
export async function submitAnswerBatch({ code, uid, round, text }) {
  const answerRef = doc(answersColRef(code));
  const authorRef = doc(authorsColRef(code), `${round}_${uid}`);

  const batch = writeBatch(getDb());
  batch.set(answerRef, { round, text });
  batch.set(authorRef, { answerId: answerRef.id });
  batch.update(roomDocRef(code), { submittedCount: increment(1) });
  await batch.commit();
  return answerRef.id;
}

// Atomic guess + room submittedCount increment in ONE writeBatch (enforced by firestore.rules).
export async function submitGuesses({ code, uid, round, guesses }) {
  const guessRef = doc(guessesColRef(code), `${round}_${uid}`);
  const batch = writeBatch(getDb());
  batch.set(guessRef, { round, guesses, submittedAt: serverTimestamp() });
  batch.update(roomDocRef(code), { submittedCount: increment(1) });
  await batch.commit();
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

export async function submitCustomPrompt({ code, uid, round, prompt }) {
  return runRoomTransaction(code, (room) => {
    if (
      room.phase !== 'prompting' ||
      room.round !== round ||
      room.promptAuthor !== uid
    ) {
      return null;
    }
    const answerTime = room.settings?.answerTime || DEFAULT_ANSWER_TIME;
    return {
      phase: 'answering',
      prompt,
      order: [],
      revealIndex: 0,
      submittedCount: 0,
      phaseDuration: answerTime,
      phaseStartedAt: serverTimestamp(),
      phaseEndsAt: Timestamp.fromMillis(Date.now() + answerTime * 1000)
    };
  });
}

export async function takeOverHost(code, uid) {
  await updateDoc(roomDocRef(code), { host: uid });
}

export function getServerTimestamp() {
  return serverTimestamp();
}

export function timestampAfterSeconds(seconds) {
  return Timestamp.fromMillis(Date.now() + seconds * 1000);
}
