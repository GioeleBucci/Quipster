import { isMuted, onMuteChange } from './sound.js';

const MANIFEST_URL = 'music/manifest.json';
const TARGET_VOLUME = 0.26;
const FADE_DURATION_MS = 450;
const FADE_STEP_MS = 30;

let manifestPromise = null;
let manifestData = null;
let currentCategory = null;
let activeAudio = null;
let activeTrackUrl = '';
let fadeInterval = null;
let desiredCategory = null;
let pendingPlayOnGesture = false;
let gestureHooked = false;
let switchSeq = 0;

function clearFade() {
  if (fadeInterval !== null) {
    clearInterval(fadeInterval);
    fadeInterval = null;
  }
}

function fadeAudioVolume(audio, fromVol, toVol, durationMs, onDone) {
  clearFade();
  if (!audio) {
    if (onDone) onDone();
    return;
  }

  const steps = Math.max(1, Math.round(durationMs / FADE_STEP_MS));
  let step = 0;
  audio.volume = Math.max(0, Math.min(1, fromVol));

  fadeInterval = window.setInterval(() => {
    step += 1;
    const progress = Math.min(1, step / steps);
    const nextVol = fromVol + (toVol - fromVol) * progress;
    audio.volume = Math.max(0, Math.min(1, nextVol));
    if (progress >= 1) {
      clearFade();
      if (onDone) onDone();
    }
  }, FADE_STEP_MS);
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
  const unlock = () => {
    if (!pendingPlayOnGesture || isMuted()) return;
    pendingPlayOnGesture = false;
    if (activeAudio && desiredCategory) {
      activeAudio
        .play()
        .then(() => {
          fadeAudioVolume(activeAudio, activeAudio.volume, TARGET_VOLUME, FADE_DURATION_MS);
        })
        .catch(() => {
          pendingPlayOnGesture = true;
        });
    } else if (desiredCategory) {
      setMusicCategory(desiredCategory);
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function stopCurrentAudio({ fade = true } = {}) {
  pendingPlayOnGesture = false;
  const prev = activeAudio;
  activeAudio = null;
  activeTrackUrl = '';
  currentCategory = null;

  if (!prev) {
    clearFade();
    return;
  }

  prev.onended = null;
  prev.onerror = null;

  if (!fade || prev.paused || prev.volume <= 0.01) {
    clearFade();
    try {
      prev.pause();
      prev.currentTime = 0;
    } catch {
      // Ignore audio teardown errors.
    }
    return;
  }

  const startVol = prev.volume;
  fadeAudioVolume(prev, startVol, 0, FADE_DURATION_MS, () => {
    try {
      prev.pause();
      prev.currentTime = 0;
    } catch {
      // Ignore audio teardown errors.
    }
  });
}

function startTrackForCategory(category, tracks, seq) {
  if (seq !== switchSeq || desiredCategory !== category || isMuted()) return;
  const url = pickTrack(tracks, activeTrackUrl);
  if (!url) return;

  const audio = new Audio(url);
  audio.preload = 'auto';
  audio.loop = tracks.length === 1;
  audio.volume = 0;

  audio.onended = () => {
    if (activeAudio !== audio || desiredCategory !== category || isMuted()) return;
    if (tracks.length > 1) {
      activeAudio = null;
      startTrackForCategory(category, tracks, switchSeq);
    }
  };

  audio.onerror = () => {
    if (activeAudio === audio) {
      activeAudio = null;
      activeTrackUrl = '';
      currentCategory = null;
    }
  };

  activeAudio = audio;
  activeTrackUrl = url;
  currentCategory = category;

  const playPromise = audio.play();
  if (playPromise && typeof playPromise.then === 'function') {
    playPromise
      .then(() => {
        if (activeAudio !== audio || isMuted()) {
          audio.pause();
          return;
        }
        pendingPlayOnGesture = false;
        fadeAudioVolume(audio, 0, TARGET_VOLUME, FADE_DURATION_MS);
      })
      .catch(() => {
        // Browser blocked autoplay before user interaction; retry on next gesture.
        pendingPlayOnGesture = true;
        ensureGestureUnlock();
      });
  } else {
    fadeAudioVolume(audio, 0, TARGET_VOLUME, FADE_DURATION_MS);
  }
}

/**
 * Switch background music to one of: 'lobby' | 'writing' | 'guessing' | 'partial' | 'final' | null.
 * Calling repeatedly with the same active category keeps the current track playing uninterrupted.
 */
export async function setMusicCategory(category) {
  const next = category || null;
  desiredCategory = next;

  if (!next) {
    switchSeq += 1;
    stopCurrentAudio({ fade: true });
    return;
  }

  if (isMuted()) {
    switchSeq += 1;
    stopCurrentAudio({ fade: false });
    return;
  }

  // Already playing (or awaiting gesture unlock for) this category — keep going smoothly.
  if (currentCategory === next && activeAudio) {
    if (activeAudio.paused && !pendingPlayOnGesture) {
      activeAudio
        .play()
        .then(() => fadeAudioVolume(activeAudio, activeAudio.volume, TARGET_VOLUME, FADE_DURATION_MS))
        .catch(() => {
          pendingPlayOnGesture = true;
          ensureGestureUnlock();
        });
    }
    return;
  }

  const seq = ++switchSeq;
  const manifest = await loadManifest();
  if (seq !== switchSeq || desiredCategory !== next || isMuted()) return;

  const tracks = Array.isArray(manifest[next]) ? manifest[next] : [];
  if (tracks.length === 0) {
    stopCurrentAudio({ fade: true });
    return;
  }

  const prev = activeAudio;
  activeAudio = null;
  activeTrackUrl = '';
  currentCategory = null;

  if (prev && !prev.paused && prev.volume > 0.01) {
    prev.onended = null;
    prev.onerror = null;
    fadeAudioVolume(prev, prev.volume, 0, Math.round(FADE_DURATION_MS * 0.7), () => {
      try {
        prev.pause();
        prev.currentTime = 0;
      } catch {
        // Ignore teardown errors.
      }
      if (seq === switchSeq && desiredCategory === next && !isMuted()) {
        startTrackForCategory(next, tracks, seq);
      }
    });
  } else {
    if (prev) {
      prev.onended = null;
      prev.onerror = null;
      try {
        prev.pause();
        prev.currentTime = 0;
      } catch {
        // Ignore teardown errors.
      }
    }
    startTrackForCategory(next, tracks, seq);
  }
}

// Keep background music strictly synced with the single top-bar sound toggle.
onMuteChange((muted) => {
  if (muted) {
    switchSeq += 1;
    stopCurrentAudio({ fade: false });
  } else if (desiredCategory) {
    setMusicCategory(desiredCategory);
  }
});
