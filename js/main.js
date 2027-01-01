import { firebaseConfig } from '../firebase-config.js';
import { HOST_HANDOVER_DELAY_MS, PREVIEW_ANIMATION_IDS, timestampToMillis } from './constants.js';
import { getActiveLanguage, t } from './i18n.js';
import { isMusicMuted, setMusicCategory, toggleMusicMute } from './music.js';
import { isMuted, playPop, toggleMute } from './sound.js';
import {
  followNextRoom,
  getHashRoomCode,
  getReconnectCandidate,
  isHost,
  leaveRoom,
  loadFirebase,
  setBeforeLeaveHook,
  startBackgroundAuth,
  state,
  subscribeState,
  tryAutoReconnect
} from './state.js';
import { clearNode, el, setUrgencyLevel, showConfirmModal, showHelpModal, showToast } from './ui.js';
import { mountLandingView } from './views/landing.js';

const appEl = document.getElementById('app');
const roomPillEl = document.getElementById('room-pill');
const helpToggleEl = document.getElementById('help-toggle');
const musicToggleEl = document.getElementById('music-toggle');
const soundToggleEl = document.getElementById('sound-toggle');
const offlineBannerEl = document.getElementById('offline-banner');
const offlineBannerTextEl = document.getElementById('offline-banner-text');
const takeoverBannerEl = document.getElementById('takeover-banner');
const takeoverTextEl = document.getElementById('takeover-text');
const takeoverBtnEl = document.getElementById('takeover-btn');
const brandLinkEl = document.getElementById('brand-link');
const brandTextEl = document.getElementById('brand-text');

const viewLoaders = {
  lobby: () => import('./views/lobby.js'),
  prompting: () => import('./views/prompting.js'),
  answering: () => import('./views/answering.js'),
  guessing: () => import('./views/guessing.js'),
  reveal: () => import('./views/reveal.js'),
  awards: () => import('./views/awards.js'),
  final: () => import('./views/final.js')
};
const viewModules = new Map();
let hostModule = null;
let hostModulePromise = null;

let activeView = null;
let activeViewKey = '';
let pendingViewKey = '';
let activeViewLang = '';
let renderSeq = 0;
let takingOver = false;
let firebaseBootstrapped = false;

function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig &&
    firebaseConfig.apiKey &&
    firebaseConfig.apiKey !== 'YOUR_API_KEY' &&
    firebaseConfig.projectId &&
    firebaseConfig.projectId !== 'YOUR_PROJECT_ID'
  );
}

function getViewModule(name) {
  if (viewModules.has(name)) return Promise.resolve(viewModules.get(name));
  const loader = viewLoaders[name];
  if (!loader) return Promise.resolve(null);
  return loader().then((mod) => {
    viewModules.set(name, mod);
    return mod;
  });
}

function prefetchView(name) {
  if (viewModules.has(name) || !viewLoaders[name]) return;
  getViewModule(name).catch(() => {});
}

function loadHostModule() {
  if (hostModule) return Promise.resolve(hostModule);
  if (!hostModulePromise) {
    hostModulePromise = import('./host.js')
      .then((mod) => {
        hostModule = mod;
        return mod;
      })
      .catch((err) => {
        hostModulePromise = null;
        throw err;
      });
  }
  return hostModulePromise;
}

function prefetchLobbyAssets() {
  prefetchView('lobby');
  loadHostModule().catch(() => {});
}

function syncHostControllerSafe() {
  if (!state.roomCode || !state.room || !isHost()) {
    if (hostModule) hostModule.syncHostController();
    return;
  }
  if (hostModule) {
    hostModule.syncHostController();
    return;
  }
  loadHostModule()
    .then((mod) => mod.syncHostController())
    .catch((err) => console.error('Could not load host controller:', err));
}

function stopHostControllerSafe() {
  if (hostModule) {
    hostModule.stopHostController();
  }
}

function renderLoadingSpinner(text) {
  clearNode(appEl);
  appEl.appendChild(
    el(
      'section',
      { className: 'panel panel--center loading-panel' },
      el('div', { className: 'spinner', 'aria-hidden': 'true' }),
      el('p', { className: 'loading-panel__text' }, text)
    )
  );
}

function mountLazyView(moduleName, mountFn, expectedKey, { loadingText = t('app.loading'), prefetchNext = [] } = {}) {
  const cached = viewModules.get(moduleName);
  if (cached) {
    pendingViewKey = '';
    activeView = mountFn(cached);
    for (const nextName of prefetchNext) prefetchView(nextName);
    return;
  }

  const seq = ++renderSeq;
  pendingViewKey = expectedKey;
  renderLoadingSpinner(loadingText);

  getViewModule(moduleName)
    .then((mod) => {
      if (seq !== renderSeq || activeViewKey !== expectedKey || !mod) return;
      pendingViewKey = '';
      activeView = mountFn(mod);
      for (const nextName of prefetchNext) prefetchView(nextName);
    })
    .catch((err) => {
      if (seq !== renderSeq) return;
      pendingViewKey = '';
      activeViewKey = '';
      handleRoomError(err?.message);
    });
}

/**
 * Animation preview route matcher (matches Freelash):
 * supports #/animations, #/animations/1..8, #animations/1..8, and /animations[/1..8].
 * Returns zero-based index (0..7) or null if not a preview URL.
 */
function getAnimationPreviewIndex() {
  const hashMatch = window.location.hash.match(/^#\/?animations(?:\/(\d+))?\/?$/i);
  const pathMatch = window.location.pathname.match(/\/animations(?:\/(\d+))?\/?$/i);
  const match = hashMatch || pathMatch;
  if (!match) return null;
  if (!match[1]) return 0;
  const num = Number.parseInt(match[1], 10);
  if (!Number.isInteger(num) || num < 1 || num > PREVIEW_ANIMATION_IDS.length) return null;
  return num - 1;
}

function handleRoomError(message) {
  showToast(message || t('app.connectionIssue'), 'error', 4500);
}

function updateMusicButton() {
  if (!musicToggleEl) return;
  const muted = isMusicMuted();
  musicToggleEl.classList.toggle('is-muted', muted);
  musicToggleEl.setAttribute('aria-pressed', String(muted));
  musicToggleEl.setAttribute('aria-label', muted ? t('app.unmuteMusic') : t('app.muteMusic'));
  musicToggleEl.setAttribute('title', t('app.toggleMusic'));
}

function updateSoundButton() {
  const muted = isMuted();
  soundToggleEl.classList.toggle('is-muted', muted);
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
  if (helpToggleEl) {
    helpToggleEl.setAttribute('aria-label', t('help.openAria'));
    helpToggleEl.setAttribute('title', t('help.openAria'));
  }
  updateMusicButton();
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

function syncMusicForState(previewIdx) {
  if (previewIdx !== null || !state.room) {
    setMusicCategory(null);
    return;
  }
  const room = state.room;
  const phase = room.phase;
  if (phase === 'lobby') {
    setMusicCategory('lobby');
  } else if (phase === 'prompting' || phase === 'answering') {
    setMusicCategory('writing');
  } else if (phase === 'guessing') {
    setMusicCategory('guessing');
  } else if (phase === 'reveal') {
    const order = room.order || [];
    const idx = room.revealIndex || 0;
    const isScoreboardStep = order.length === 0 || idx >= order.length;
    setMusicCategory(isScoreboardStep ? 'partial' : null);
  } else if (phase === 'final') {
    setMusicCategory('final');
  } else {
    setMusicCategory(null);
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
  syncMusicForState(previewIdx);
  if (previewIdx !== null) {
    const nextKey = `preview:${previewIdx}`;
    if (!langChanged && ((nextKey === activeViewKey && activeView) || nextKey === pendingViewKey)) {
      return;
    }
    renderSeq += 1;
    pendingViewKey = '';
    if (activeView && typeof activeView.destroy === 'function') {
      activeView.destroy();
    }
    activeView = null;
    activeViewKey = nextKey;
    mountLazyView(
      'awards',
      (mod) =>
        mod.mountAwardPreviewView(appEl, {
          index: previewIdx,
          onSelectIndex: (nextIdx) => {
            window.location.hash = `#/animations/${nextIdx + 1}`;
          }
        }),
      nextKey
    );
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
  if (nextKey === pendingViewKey && !langChanged) {
    return;
  }

  renderSeq += 1;
  pendingViewKey = '';
  setUrgencyLevel('none');
  if (activeView && typeof activeView.destroy === 'function') {
    activeView.destroy();
  }
  activeView = null;
  activeViewKey = nextKey;

  if (nextKey.startsWith('loading:')) {
    renderLoadingSpinner(t('app.joiningRoom', { code: state.roomCode }));
    return;
  }

  if (!state.room) {
    stopHostControllerSafe();
    activeView = mountLandingView(appEl, { onRoomError: handleRoomError });
    return;
  }

  const phase = state.room.phase;
  if (phase === 'lobby') {
    mountLazyView('lobby', (mod) => mod.mountLobbyView(appEl), nextKey, {
      loadingText: t('app.joiningRoom', { code: state.roomCode }),
      prefetchNext: ['answering']
    });
  } else if (phase === 'prompting') {
    mountLazyView('prompting', (mod) => mod.mountPromptingView(appEl), nextKey, {
      prefetchNext: ['answering']
    });
  } else if (phase === 'answering') {
    mountLazyView('answering', (mod) => mod.mountAnsweringView(appEl), nextKey, {
      prefetchNext: ['guessing']
    });
  } else if (phase === 'guessing') {
    mountLazyView('guessing', (mod) => mod.mountGuessingView(appEl), nextKey, {
      prefetchNext: ['reveal']
    });
  } else if (phase === 'reveal') {
    mountLazyView('reveal', (mod) => mod.mountRevealView(appEl), nextKey, {
      prefetchNext: ['prompting', 'awards', 'final']
    });
  } else if (phase === 'awards') {
    mountLazyView('awards', (mod) => mod.mountAwardsView(appEl), nextKey, {
      prefetchNext: ['final']
    });
  } else if (phase === 'final') {
    mountLazyView(
      'final',
      (mod) => mod.mountFinalView(appEl, { onRoomError: handleRoomError }),
      nextKey
    );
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

  if (helpToggleEl) {
    helpToggleEl.addEventListener('click', () => {
      playPop();
      showHelpModal();
    });
  }

  if (musicToggleEl) {
    musicToggleEl.addEventListener('click', () => {
      toggleMusicMute();
      updateMusicButton();
      playPop();
    });
  }

  soundToggleEl.addEventListener('click', () => {
    toggleMute();
    updateSoundButton();
  });

  window.addEventListener('online', () => {
    updateOfflineBanner();
    showToast(t('app.backOnline'), 'success');
  });
  window.addEventListener('offline', updateOfflineBanner);

  setBeforeLeaveHook(stopHostControllerSafe);

  brandLinkEl.addEventListener('click', async (e) => {
    e.preventDefault();
    if (getAnimationPreviewIndex() !== null) {
      playPop();
      window.location.hash = '#/';
      return;
    }
    if (state.roomCode) {
      const phase = state.room?.phase;
      if (phase && phase !== 'lobby' && phase !== 'final') {
        const ok = await showConfirmModal({
          title: t('app.leaveModalTitle'),
          body: t('app.leaveModalBody'),
          confirmLabel: t('lobby.leaveRoom')
        });
        if (!ok) return;
      }
      playPop();
      await leaveRoom();
    }
  });

  takeoverBtnEl.addEventListener('click', async () => {
    if (takingOver || !state.roomCode || !state.uid) return;
    takingOver = true;
    takeoverBtnEl.disabled = true;
    takeoverBtnEl.textContent = t('app.takingOver');
    playPop();
    try {
      const { takeOverHost } = await loadFirebase();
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

    subscribeState((_state, reason) => {
      syncHostControllerSafe();
      renderCurrentView(reason);
    });

    // Periodic check for host takeover banner visibility.
    window.setInterval(updateTakeoverBanner, 1000);

    const { hashCode, savedCode } = getReconnectCandidate();
    const shouldBlockForReconnect = Boolean(savedCode && (!hashCode || hashCode === savedCode));

    if (shouldBlockForReconnect) {
      // Returning player with an active saved room: restore auth + room directly.
      try {
        const user = await startBackgroundAuth();
        const reconnected = await tryAutoReconnect(user.uid, handleRoomError);
        if (!reconnected) {
          renderCurrentView();
          prefetchLobbyAssets();
        }
      } catch (err) {
        renderFatalAuthError(err);
      }
      return;
    }

    // Fresh visit or #CODE invite link: render landing immediately and warm up Firebase in parallel.
    if (hashCode) {
      state.prefillJoinCode = hashCode;
    }
    renderCurrentView();

    startBackgroundAuth()
      .then(async (user) => {
        prefetchLobbyAssets();
        if (hashCode && !state.roomCode && !state.landingSubmitting) {
          await tryAutoReconnect(user.uid, handleRoomError);
        }
      })
      .catch((err) => {
        // Keep landing interactive; submitting the form retries sign-in and surfaces errors inline.
        console.warn('Background Firebase warmup failed:', err);
      });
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
    if (state.roomCode) {
      activeViewKey = '';
      renderCurrentView();
      return;
    }
    const hashCode = getHashRoomCode();
    if (hashCode) {
      state.prefillJoinCode = hashCode;
      activeViewKey = '';
      renderCurrentView();
    } else if (activeViewKey.startsWith('preview:') || activeViewKey === '') {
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
