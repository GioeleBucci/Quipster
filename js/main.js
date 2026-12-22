import { HOST_HANDOVER_DELAY_MS } from './constants.js';
import {
  ensureSignedIn,
  isFirebaseConfigured,
  takeOverHost,
  timestampToMillis
} from './firebase.js';
import { stopHostController, syncHostController } from './host.js';
import { isMuted, playPop, toggleMute } from './sound.js';
import {
  followNextRoom,
  getHashRoomCode,
  isHost,
  leaveRoomLocal,
  state,
  subscribeState,
  tryAutoReconnect
} from './state.js';
import { clearNode, el, showToast } from './ui.js';
import { mountAnsweringView } from './views/answering.js';
import { mountFinalView } from './views/final.js';
import { mountGuessingView } from './views/guessing.js';
import { mountLandingView } from './views/landing.js';
import { mountLobbyView } from './views/lobby.js';
import { mountRevealView } from './views/reveal.js';

const appEl = document.getElementById('app');
const roomPillEl = document.getElementById('room-pill');
const soundToggleEl = document.getElementById('sound-toggle');
const soundIconEl = document.getElementById('sound-icon');
const offlineBannerEl = document.getElementById('offline-banner');
const takeoverBannerEl = document.getElementById('takeover-banner');
const takeoverBtnEl = document.getElementById('takeover-btn');
const brandLinkEl = document.getElementById('brand-link');

let activeView = null;
let activeViewKey = '';
let takingOver = false;

function handleRoomError(message) {
  showToast(message || 'Connection issue.', 'error', 4500);
}

function updateSoundButton() {
  const muted = isMuted();
  soundIconEl.textContent = muted ? '🔇' : '🔊';
  soundToggleEl.setAttribute('aria-pressed', String(muted));
  soundToggleEl.setAttribute('aria-label', muted ? 'Unmute sound effects' : 'Mute sound effects');
}

function updateOfflineBanner() {
  offlineBannerEl.classList.toggle('hidden', navigator.onLine !== false);
}

function updateTakeoverBanner() {
  const room = state.room;
  const eligiblePhase = room && ['answering', 'guessing', 'reveal'].includes(room.phase);
  const endsAtMs = eligiblePhase ? timestampToMillis(room.phaseEndsAt) : null;
  const overdue =
    eligiblePhase &&
    !isHost() &&
    endsAtMs !== null &&
    Date.now() >= endsAtMs + HOST_HANDOVER_DELAY_MS;

  takeoverBannerEl.classList.toggle('hidden', !overdue);
  if (!overdue) {
    takingOver = false;
    takeoverBtnEl.disabled = false;
    takeoverBtnEl.textContent = 'Take Over';
  }
}

function updateTopbar() {
  if (state.roomCode) {
    roomPillEl.textContent = `ROOM ${state.roomCode}`;
    roomPillEl.classList.remove('hidden');
  } else {
    roomPillEl.textContent = '';
    roomPillEl.classList.add('hidden');
  }
}

function renderCurrentView(reason = 'update') {
  updateTopbar();
  updateTakeoverBanner();

  // Auto-follow "Play Again" room if the host opened one.
  if (state.room?.nextRoom && state.room.nextRoom !== state.roomCode) {
    followNextRoom(state.room.nextRoom, handleRoomError);
  }

  let nextKey = 'landing';
  if (state.roomCode && !state.room) {
    nextKey = `loading:${state.roomCode}`;
  } else if (state.room) {
    nextKey = `${state.roomCode}:${state.room.phase}:${state.room.round}`;
  }

  if (nextKey === activeViewKey && activeView) {
    activeView.update(reason);
    return;
  }

  if (activeView && typeof activeView.destroy === 'function') {
    activeView.destroy();
  }
  activeView = null;
  activeViewKey = nextKey;

  if (nextKey.startsWith('loading:')) {
    clearNode(appEl);
    appEl.appendChild(
      el(
        'section',
        { className: 'panel panel--center loading-panel' },
        el('div', { className: 'spinner', 'aria-hidden': 'true' }),
        el('p', { className: 'loading-panel__text' }, `Joining room ${state.roomCode}…`)
      )
    );
    return;
  }

  if (!state.room) {
    stopHostController();
    activeView = mountLandingView(appEl, { onRoomError: handleRoomError });
    return;
  }

  const phase = state.room.phase;
  if (phase === 'lobby') {
    activeView = mountLobbyView(appEl);
  } else if (phase === 'answering') {
    activeView = mountAnsweringView(appEl);
  } else if (phase === 'guessing') {
    activeView = mountGuessingView(appEl);
  } else if (phase === 'reveal') {
    activeView = mountRevealView(appEl);
  } else if (phase === 'final') {
    activeView = mountFinalView(appEl, { onRoomError: handleRoomError });
  } else {
    activeView = mountLandingView(appEl, { onRoomError: handleRoomError });
  }
}

function renderSetupRequiredScreen() {
  clearNode(appEl);
  appEl.appendChild(
    el(
      'section',
      { className: 'view-enter stack stack--md' },
      el(
        'div',
        { className: 'hero-title' },
        el('div', { className: 'hero-eyebrow' }, 'ALMOST READY TO PLAY'),
        el('h1', { className: 'display-title display-title--sm' }, 'WHO WROTE THAT?!')
      ),
      el(
        'div',
        { className: 'panel stack stack--sm' },
        el('h2', { className: 'section-title' }, 'Firebase Config Needed'),
        el(
          'p',
          {},
          'Paste your Firebase Spark-plan web app config into firebase-config.js, enable Anonymous Auth, and publish firestore.rules.'
        ),
        el(
          'ol',
          { className: 'setup-list' },
          el('li', {}, 'Create a free Spark project in the Firebase Console.'),
          el('li', {}, 'Register a Web App and copy firebaseConfig into firebase-config.js.'),
          el('li', {}, 'Enable Authentication → Sign-in method → Anonymous.'),
          el('li', {}, 'Create Cloud Firestore (Production mode) and publish firestore.rules.'),
          el('li', {}, 'Reload this page and start hosting!')
        ),
        el('p', { className: 'muted-note' }, 'See README.md for the complete walkthrough, App Check setup, and testing checklist.')
      )
    )
  );
}

function renderFatalAuthError(err) {
  clearNode(appEl);
  appEl.appendChild(
    el(
      'section',
      { className: 'panel panel--center stack stack--sm' },
      el('h2', { className: 'section-title' }, 'Could Not Connect to Firebase'),
      el('p', { className: 'muted-note' }, err?.message || 'Check your Firebase config and Anonymous Auth setting.'),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn--yellow',
          onClick: () => window.location.reload()
        },
        'Retry'
      )
    )
  );
}

async function bootstrap() {
  updateSoundButton();
  updateOfflineBanner();

  soundToggleEl.addEventListener('click', () => {
    toggleMute();
    updateSoundButton();
  });

  window.addEventListener('online', () => {
    updateOfflineBanner();
    showToast('Back online!', 'success');
  });
  window.addEventListener('offline', updateOfflineBanner);

  brandLinkEl.addEventListener('click', (e) => {
    e.preventDefault();
    if (state.roomCode) {
      playPop();
      leaveRoomLocal();
    }
  });

  takeoverBtnEl.addEventListener('click', async () => {
    if (takingOver || !state.roomCode || !state.uid) return;
    takingOver = true;
    takeoverBtnEl.disabled = true;
    takeoverBtnEl.textContent = 'Taking over…';
    playPop();
    try {
      await takeOverHost(state.roomCode, state.uid);
      showToast('You are now the host!', 'success');
    } catch (err) {
      takingOver = false;
      takeoverBtnEl.disabled = false;
      takeoverBtnEl.textContent = 'Take Over';
      showToast(
        err?.code === 'permission-denied'
          ? 'Wait a couple more seconds for server time to catch up, then try again.'
          : err?.message || 'Could not take over host.',
        'error'
      );
    }
  });

  window.addEventListener('hashchange', () => {
    if (!state.uid || state.roomCode) return;
    const hashCode = getHashRoomCode();
    if (hashCode) {
      state.prefillJoinCode = hashCode;
      activeViewKey = '';
      renderCurrentView();
    }
  });

  if (!isFirebaseConfigured()) {
    renderSetupRequiredScreen();
    return;
  }

  try {
    const user = await ensureSignedIn();
    state.uid = user.uid;
  } catch (err) {
    renderFatalAuthError(err);
    return;
  }

  subscribeState((_state, reason) => {
    syncHostController();
    renderCurrentView(reason);
  });

  // Periodic check for host takeover banner visibility.
  window.setInterval(updateTakeoverBanner, 1000);

  const reconnected = await tryAutoReconnect(state.uid, handleRoomError);
  if (!reconnected) {
    renderCurrentView();
  }
}

bootstrap();
