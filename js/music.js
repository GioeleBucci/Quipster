import { STORAGE_KEYS } from './constants.js';

const MANIFEST_URL = 'music/manifest.json';
const TARGET_VOLUME = 0.26;
const FADE_DURATION_MS = 450;
const FADE_STEP_MS = 30;

let musicMuted =
  typeof localStorage !== 'undefined' &&
  localStorage.getItem(STORAGE_KEYS.MUSIC_MUTED) === 'true';

let manifestPromise = null;
let manifestData = null;

// Track every live Audio instance and its own fade timer so no track can ever be
// orphaned by overlapping fades, rapid screen switches, or mute toggles.
const liveAudios = new Set();
const fadeTimers = new Map();

let currentCategory = null;
let activeAudio = null;
let activeTrackUrl = '';
let lastTrackUrl = '';
let desiredCategory = null;
let switchingToCategory = null;
let pendingPlayOnGesture = false;
let gestureHooked = false;
let pausedForBackground = false;
let visibilityHooked = false;
let switchSeq = 0;

function isMobileDevice() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const uaMobile =
    navigator.userAgentData?.mobile === true ||
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(
      navigator.userAgent || ''
    );
  return coarse || uaMobile;
}

function isHiddenOnMobile() {
  return (
    isMobileDevice() &&
    typeof document !== 'undefined' &&
    (document.hidden || document.visibilityState === 'hidden')
  );
}

function clearAudioFade(audio) {
  const timer = fadeTimers.get(audio);
  if (timer !== undefined) {
    clearInterval(timer);
    fadeTimers.delete(audio);
  }
}

function killAudio(audio) {
  if (!audio) return;
  clearAudioFade(audio);
  audio.onended = null;
  audio.onerror = null;
  if (activeAudio === audio) {
    activeAudio = null;
    activeTrackUrl = '';
    currentCategory = null;
  }
  liveAudios.delete(audio);
  try {
    audio.muted = true;
    audio.volume = 0;
    audio.pause();
    audio.currentTime = 0;
  } catch {
    // Ignore audio teardown errors.
  }
}

function killAllAudio() {
  pendingPlayOnGesture = false;
  switchingToCategory = null;
  activeAudio = null;
  activeTrackUrl = '';
  currentCategory = null;
  for (const audio of Array.from(liveAudios)) {
    killAudio(audio);
  }
}

function fadeAudioVolume(audio, fromVol, toVol, durationMs, onDone) {
  if (!audio || !liveAudios.has(audio)) {
    if (onDone) onDone();
    return;
  }
  clearAudioFade(audio);

  const steps = Math.max(1, Math.round(durationMs / FADE_STEP_MS));
  let step = 0;
  try {
    audio.volume = Math.max(0, Math.min(1, fromVol));
  } catch {
    // Ignore read-only volume errors on mobile browsers (e.g. iOS Safari).
  }

  const timer = window.setInterval(() => {
    if (!liveAudios.has(audio)) {
      clearAudioFade(audio);
      return;
    }
    step += 1;
    const progress = Math.min(1, step / steps);
    const nextVol = fromVol + (toVol - fromVol) * progress;
    try {
      audio.volume = Math.max(0, Math.min(1, nextVol));
    } catch {
      // Ignore read-only volume errors.
    }
    if (progress >= 1) {
      clearAudioFade(audio);
      if (onDone) onDone();
    }
  }, FADE_STEP_MS);

  fadeTimers.set(audio, timer);
}

function fadeOutLiveAudios(durationMs, onAllDone) {
  pendingPlayOnGesture = false;
  activeAudio = null;
  activeTrackUrl = '';
  currentCategory = null;

  const fading = [];
  for (const audio of Array.from(liveAudios)) {
    audio.onended = null;
    audio.onerror = null;
    if (audio.paused || audio.muted || audio.volume <= 0.01) {
      killAudio(audio);
    } else {
      fading.push(audio);
    }
  }

  if (fading.length === 0) {
    if (onAllDone) onAllDone();
    return;
  }

  let remaining = fading.length;
  for (const audio of fading) {
    fadeAudioVolume(audio, audio.volume, 0, durationMs, () => {
      killAudio(audio);
      remaining -= 1;
      if (remaining === 0 && onAllDone) {
        onAllDone();
      }
    });
  }
}

async function loadManifest() {
  if (manifestData) return manifestData;
  if (!manifestPromise) {
    manifestPromise = fetch(MANIFEST_URL, { cache: 'no-cache' })
      .then((res) => (res.ok ? res.json() : {}))
      .then((json) => {
        manifestData = json && typeof json === 'object' ? json : {};
        return manifestData;
      })
      .catch(() => {
        manifestData = {};
        return manifestData;
      });
  }
  return manifestPromise;
}

function pickTrack(tracks, excludeUrl = '') {
  if (!Array.isArray(tracks) || tracks.length === 0) return '';
  if (tracks.length === 1) return tracks[0];
  const pool = tracks.filter((url) => url !== excludeUrl);
  const list = pool.length > 0 ? pool : tracks;
  return list[Math.floor(Math.random() * list.length)];
}

function ensureGestureUnlock() {
  if (gestureHooked) return;
  gestureHooked = true;
  const unlock = (event) => {
    if (!pendingPlayOnGesture || musicMuted || pausedForBackground || isHiddenOnMobile()) return;
    if (event?.target?.closest?.('#music-toggle')) return;
    pendingPlayOnGesture = false;

    const audio = activeAudio;
    const targetCategory = desiredCategory;
    if (audio && liveAudios.has(audio) && targetCategory) {
      audio.muted = false;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (
              activeAudio !== audio ||
              !liveAudios.has(audio) ||
              musicMuted ||
              pausedForBackground ||
              isHiddenOnMobile() ||
              desiredCategory !== targetCategory
            ) {
              if ((pausedForBackground || isHiddenOnMobile()) && activeAudio === audio) {
                try { audio.pause(); } catch {}
              } else {
                killAudio(audio);
              }
              return;
            }
            fadeAudioVolume(audio, audio.volume, TARGET_VOLUME, FADE_DURATION_MS);
          })
          .catch(() => {
            if (
              activeAudio === audio &&
              liveAudios.has(audio) &&
              !musicMuted &&
              !pausedForBackground &&
              desiredCategory === targetCategory
            ) {
              pendingPlayOnGesture = true;
            }
          });
      } else {
        fadeAudioVolume(audio, audio.volume, TARGET_VOLUME, FADE_DURATION_MS);
      }
    } else if (targetCategory) {
      setMusicCategory(targetCategory);
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function startTrackForCategory(category, tracks, seq) {
  if (
    seq !== switchSeq ||
    desiredCategory !== category ||
    musicMuted ||
    pausedForBackground ||
    isHiddenOnMobile()
  ) {
    return;
  }

  // Invariant: guarantee no other track can ever remain playing alongside the new one.
  for (const existing of Array.from(liveAudios)) {
    killAudio(existing);
  }

  const url = pickTrack(tracks, lastTrackUrl);
  if (!url) {
    switchingToCategory = null;
    return;
  }

  const audio = new Audio(url);
  audio.preload = 'auto';
  audio.loop = tracks.length === 1;
  audio.muted = false;
  audio.volume = 0;

  liveAudios.add(audio);

  audio.onended = () => {
    if (
      activeAudio !== audio ||
      !liveAudios.has(audio) ||
      desiredCategory !== category ||
      musicMuted ||
      pausedForBackground ||
      isHiddenOnMobile()
    ) {
      killAudio(audio);
      return;
    }
    if (tracks.length > 1) {
      killAudio(audio);
      startTrackForCategory(category, tracks, switchSeq);
    }
  };

  audio.onerror = () => {
    killAudio(audio);
  };

  activeAudio = audio;
  activeTrackUrl = url;
  lastTrackUrl = url;
  currentCategory = category;
  switchingToCategory = null;

  const playPromise = audio.play();
  if (playPromise && typeof playPromise.then === 'function') {
    playPromise
      .then(() => {
        if (
          activeAudio !== audio ||
          !liveAudios.has(audio) ||
          musicMuted ||
          pausedForBackground ||
          isHiddenOnMobile() ||
          desiredCategory !== category
        ) {
          if ((pausedForBackground || isHiddenOnMobile()) && activeAudio === audio) {
            try { audio.pause(); } catch {}
          } else {
            killAudio(audio);
          }
          return;
        }
        pendingPlayOnGesture = false;
        audio.muted = false;
        fadeAudioVolume(audio, 0, TARGET_VOLUME, FADE_DURATION_MS);
      })
      .catch(() => {
        if (
          activeAudio !== audio ||
          !liveAudios.has(audio) ||
          musicMuted ||
          pausedForBackground ||
          isHiddenOnMobile() ||
          desiredCategory !== category
        ) {
          killAudio(audio);
          return;
        }
        // Browser blocked autoplay before user interaction; retry on next gesture.
        pendingPlayOnGesture = true;
        ensureGestureUnlock();
      });
  } else {
    if (activeAudio !== audio || !liveAudios.has(audio) || musicMuted || pausedForBackground) {
      killAudio(audio);
      return;
    }
    fadeAudioVolume(audio, 0, TARGET_VOLUME, FADE_DURATION_MS);
  }
}

function pauseForMobileBackground() {
  if (!isMobileDevice()) return;
  pausedForBackground = true;
  pendingPlayOnGesture = false;
  switchingToCategory = null;
  switchSeq += 1;

  for (const audio of Array.from(liveAudios)) {
    clearAudioFade(audio);
    if (audio === activeAudio) {
      try {
        audio.pause();
      } catch {
        // Ignore pause errors.
      }
    } else {
      killAudio(audio);
    }
  }
}

function resumeFromMobileBackground() {
  if (!pausedForBackground) return;
  if (typeof document !== 'undefined' && (document.hidden || document.visibilityState === 'hidden')) {
    return;
  }
  pausedForBackground = false;

  if (musicMuted || !desiredCategory) {
    killAllAudio();
    return;
  }

  if (activeAudio && liveAudios.has(activeAudio) && currentCategory === desiredCategory) {
    const audio = activeAudio;
    const targetCategory = desiredCategory;
    audio.muted = false;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (
            activeAudio !== audio ||
            !liveAudios.has(audio) ||
            musicMuted ||
            pausedForBackground ||
            isHiddenOnMobile() ||
            desiredCategory !== targetCategory
          ) {
            if ((pausedForBackground || isHiddenOnMobile()) && activeAudio === audio) {
              try { audio.pause(); } catch {}
            } else {
              killAudio(audio);
            }
            return;
          }
          fadeAudioVolume(audio, 0, TARGET_VOLUME, Math.round(FADE_DURATION_MS * 0.7));
        })
        .catch(() => {
          if (
            activeAudio === audio &&
            liveAudios.has(audio) &&
            !musicMuted &&
            !pausedForBackground &&
            desiredCategory === targetCategory
          ) {
            pendingPlayOnGesture = true;
            ensureGestureUnlock();
          }
        });
    } else {
      fadeAudioVolume(audio, 0, TARGET_VOLUME, Math.round(FADE_DURATION_MS * 0.7));
    }
    return;
  }

  setMusicCategory(desiredCategory);
}

function ensureVisibilityHandling() {
  if (visibilityHooked || typeof document === 'undefined' || typeof window === 'undefined') return;
  visibilityHooked = true;

  document.addEventListener('visibilitychange', () => {
    if (document.hidden || document.visibilityState === 'hidden') {
      pauseForMobileBackground();
    } else {
      resumeFromMobileBackground();
    }
  });
  window.addEventListener('pagehide', () => pauseForMobileBackground());
  window.addEventListener('pageshow', () => resumeFromMobileBackground());
  document.addEventListener('freeze', () => pauseForMobileBackground());
}

ensureVisibilityHandling();

export function isMusicMuted() {
  return musicMuted;
}

export function setMusicMuted(next) {
  musicMuted = Boolean(next);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEYS.MUSIC_MUTED, String(musicMuted));
  }
  if (musicMuted) {
    switchSeq += 1;
    killAllAudio();
  } else if (desiredCategory) {
    setMusicCategory(desiredCategory);
  }
  return musicMuted;
}

export function toggleMusicMute() {
  return setMusicMuted(!musicMuted);
}

/**
 * Switch background music to one of: 'lobby' | 'writing' | 'guessing' | 'partial' | 'final' | null.
 * Calling repeatedly with the same active category keeps the current track playing uninterrupted.
 */
export async function setMusicCategory(category) {
  const next = category || null;

  if (!next) {
    if (desiredCategory === null && !activeAudio && !switchingToCategory) {
      return;
    }
    desiredCategory = null;
    switchingToCategory = null;
    switchSeq += 1;
    fadeOutLiveAudios(FADE_DURATION_MS);
    return;
  }

  desiredCategory = next;

  if (musicMuted) {
    switchingToCategory = null;
    switchSeq += 1;
    killAllAudio();
    return;
  }

  if (pausedForBackground || isHiddenOnMobile()) {
    pausedForBackground = true;
    switchingToCategory = null;
    switchSeq += 1;
    if (currentCategory !== next) {
      killAllAudio();
    }
    return;
  }

  // Already playing (or awaiting gesture unlock for) this category — keep going smoothly.
  if (currentCategory === next && activeAudio && liveAudios.has(activeAudio)) {
    const audio = activeAudio;
    if (audio.paused && !pendingPlayOnGesture) {
      audio.muted = false;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (
              activeAudio !== audio ||
              !liveAudios.has(audio) ||
              musicMuted ||
              desiredCategory !== next
            ) {
              killAudio(audio);
              return;
            }
            fadeAudioVolume(audio, audio.volume, TARGET_VOLUME, FADE_DURATION_MS);
          })
          .catch(() => {
            if (activeAudio === audio && liveAudios.has(audio) && !musicMuted && desiredCategory === next) {
              pendingPlayOnGesture = true;
              ensureGestureUnlock();
            }
          });
      } else {
        fadeAudioVolume(audio, audio.volume, TARGET_VOLUME, FADE_DURATION_MS);
      }
    }
    return;
  }

  // Already transitioning to this category (awaiting manifest or fading out previous track).
  if (switchingToCategory === next) {
    return;
  }

  switchingToCategory = next;
  const seq = ++switchSeq;
  const manifest = await loadManifest();
  if (seq !== switchSeq || desiredCategory !== next || musicMuted) return;

  const tracks = Array.isArray(manifest[next]) ? manifest[next] : [];
  if (tracks.length === 0) {
    switchingToCategory = null;
    fadeOutLiveAudios(FADE_DURATION_MS);
    return;
  }

  fadeOutLiveAudios(Math.round(FADE_DURATION_MS * 0.7), () => {
    if (seq === switchSeq && desiredCategory === next && !musicMuted) {
      startTrackForCategory(next, tracks, seq);
    }
  });
}
