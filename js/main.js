import { AWARD_IDS, HOST_HANDOVER_DELAY_MS } from './constants.js';
import {
  ensureSignedIn,
  isFirebaseConfigured,
  takeOverHost,
  timestampToMillis
} from './firebase.js';
import { stopHostController, syncHostController } from './host.js';
import { getActiveLanguage, t } from './i18n.js';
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
import { mountAwardPreviewView, mountAwardsView } from './views/awards.js';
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
const offlineBannerTextEl = document.getElementById('offline-banner-text');
const takeoverBannerEl = document.getElementById('takeover-banner');
const takeoverTextEl = document.getElementById('takeover-text');
const takeoverBtnEl = document.getElementById('takeover-btn');
const brandLinkEl = document.getElementById('brand-link');
const brandTextEl = document.getElementById('brand-text');

let activeView = null;
let activeViewKey = '';
let activeViewLang = '';
let takingOver = false;
let firebaseBootstrapped = false;

/**
 * Hidden animation preview route matcher:
 * supports #/animations/1..6, #animations/1..6, and /animations/1..6.
 * Returns zero-based index (0..5) or null if not a preview URL.
 */
function getAnimationPreviewIndex() {
  const hashMatch = window.location.hash.match(/^#\/?animations\/(\d+)\/?$/i);
  const pathMatch = window.location.pathname.match(/\/animations\/(\d+)\/?$/i);
  const raw = hashMatch ? hashMatch[1] : pathMatch ? pathMatch[1] : null;
  if (!raw) return null;
  const num = Number.parseInt(raw, 10);
  if (!Number.isInteger(num) || num < 1 || num > AWARD_IDS.length) return null;
  return num - 1;
}

function handleRoomError(message) {
  showToast(message || t('app.connectionIssue'), 'error', 4500);
}

function updateSoundButton() {
  const muted = isMuted();
  soundIconEl.textContent = muted ? '🔇' : '🔊';
  soundToggleEl.setAttribute('aria-pressed', String(muted));
  soundToggleEl.setAttribute('aria-label', muted ? t('app.unmuteSound') : t('app.muteSound'));
  soundToggleEl.setAttribute('title', t('app.toggleSound'));
}

function updateChromeLanguage() {
  const lang = getActiveLanguage();
  document.documentElement.lang = lang;
  document.title = t('app.title');
  if (brandTextEl) brandTextEl.textContent = t('app.brand');
  if (brandLinkEl) brandLinkEl.setAttribute('aria-label', t('app.brandHome'));
  if (offlineBannerTextEl) offlineBannerTextEl.textContent = t('app.offlineBanner');
  if (takeoverTextEl) takeoverTextEl.textContent = t('app.takeoverBanner');
  if (takeoverBtnEl && !takingOver) takeoverBtnEl.textContent = t('app.takeoverBtn');
  updateSoundButton();
}

function updateOfflineBanner() {
  offlineBannerEl.classList.toggle('hidden', navigator.onLine !== false);
}

function updateTakeoverBanner() {
  const room = state.room;
  const eligiblePhase = room && ['answering', 'guessing', 'reveal', 'awards'].includes(room.phase);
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
    takeoverBtnEl.textContent = t('app.takeoverBtn');
  }
}

function updateTopbar() {
  const previewIdx = getAnimationPreviewIndex();
  if (previewIdx !== null) {
    roomPillEl.textContent = t('app.roomPill', { code: 'DEMO' });
    roomPillEl.setAttribute('aria-label', t('app.roomPillAria', { code: 'DEMO' }));
    roomPillEl.classList.remove('hidden');
  } else if (state.roomCode) {
    roomPillEl.textContent = t('app.roomPill', { code: state.roomCode });
    roomPillEl.setAttribute('aria-label', t('app.roomPillAria', { code: state.roomCode }));
    roomPillEl.classList.remove('hidden');
  } else {
    roomPillEl.textContent = '';
    roomPillEl.classList.add('hidden');
  }
}

function renderCurrentView(reason = 'update') {
  const lang = getActiveLanguage();
  const langChanged = lang !== activeViewLang;
  if (langChanged) {
    activeViewLang = lang;
    updateChromeLanguage();
  }

  updateTopbar();
  updateTakeoverBanner();

  // Hidden animation preview route (works offline without Firebase or a room).
  const previewIdx = getAnimationPreviewIndex();
  if (previewIdx !== null) {
    const nextKey = `preview:${previewIdx}`;
    if (nextKey === activeViewKey && !langChanged && activeView) {
      return;
    }
    if (activeView && typeof activeView.destroy === 'function') {
      activeView.destroy();
    }
    activeView = null;
    activeViewKey = nextKey;
    activeView = mountAwardPreviewView(appEl, {
      index: previewIdx,
      onSelectIndex: (nextIdx) => {
        window.location.hash = `#/animations/${nextIdx + 1}`;
      }
    });
    return;
  }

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

  if (nextKey === activeViewKey && !langChanged && activeView) {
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
        el('p', { className: 'loading-panel__text' }, t('app.joiningRoom', { code: state.roomCode }))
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
  } else if (phase === 'awards') {
    activeView = mountAwardsView(appEl);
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
        el('div', { className: 'hero-eyebrow' }, t('setup.eyebrow')),
        el('h1', { className: 'display-title display-title--sm' }, t('app.brand'))
      ),
      el(
        'div',
        { className: 'panel stack stack--sm' },
        el('h2', { className: 'section-title' }, t('setup.title')),
        el('p', {}, t('setup.desc')),
        el(
          'ol',
          { className: 'setup-list' },
          el('li', {}, t('setup.step1')),
          el('li', {}, t('setup.step2')),
          el('li', {}, t('setup.step3')),
          el('li', {}, t('setup.step4')),
          el('li', {}, t('setup.step5'))
        ),
        el('p', { className: 'muted-note' }, t('setup.readmeNote'))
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
      el('h2', { className: 'section-title' }, t('auth.errTitle')),
      el('p', { className: 'muted-note' }, err?.message || t('auth.errDesc')),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn--yellow',
          onClick: () => window.location.reload()
        },
        t('auth.retry')
      )
    )
  );
}

async function bootstrap() {
  updateChromeLanguage();
  updateOfflineBanner();

  soundToggleEl.addEventListener('click', () => {
    toggleMute();
    updateSoundButton();
  });

  window.addEventListener('online', () => {
    updateOfflineBanner();
    showToast(t('app.backOnline'), 'success');
  });
  window.addEventListener('offline', updateOfflineBanner);

  brandLinkEl.addEventListener('click', (e) => {
    e.preventDefault();
    if (getAnimationPreviewIndex() !== null) {
      playPop();
      window.location.hash = '#/';
      return;
    }
    if (state.roomCode) {
      playPop();
      leaveRoomLocal();
    }
  });

  takeoverBtnEl.addEventListener('click', async () => {
    if (takingOver || !state.roomCode || !state.uid) return;
    takingOver = true;
    takeoverBtnEl.disabled = true;
    takeoverBtnEl.textContent = t('app.takingOver');
    playPop();
    try {
      await takeOverHost(state.roomCode, state.uid);
      showToast(t('app.nowHost'), 'success');
    } catch (err) {
      takingOver = false;
      takeoverBtnEl.disabled = false;
      takeoverBtnEl.textContent = t('app.takeoverBtn');
      showToast(
        err?.code === 'permission-denied'
          ? t('app.takeoverWait')
          : err?.message || t('app.takeoverFailed'),
        'error'
      );
    }
  });

  async function initFirebaseFlow() {
    if (firebaseBootstrapped) return;
    firebaseBootstrapped = true;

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

  window.addEventListener('hashchange', () => {
    if (getAnimationPreviewIndex() !== null) {
      activeViewKey = '';
      renderCurrentView();
      return;
    }
    if (!firebaseBootstrapped) {
      activeViewKey = '';
      initFirebaseFlow();
      return;
    }
    if (!state.uid || state.roomCode) {
      activeViewKey = '';
      renderCurrentView();
      return;
    }
    const hashCode = getHashRoomCode();
    if (hashCode) {
      state.prefillJoinCode = hashCode;
      activeViewKey = '';
      renderCurrentView();
    } else if (activeViewKey.startsWith('preview:')) {
      activeViewKey = '';
      renderCurrentView();
    }
  });

  if (getAnimationPreviewIndex() !== null) {
    renderCurrentView();
    return;
  }

  await initFirebaseFlow();
}

bootstrap();
