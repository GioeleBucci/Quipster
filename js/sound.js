import { STORAGE_KEYS } from './constants.js';

let audioCtx = null;
let muted = localStorage.getItem(STORAGE_KEYS.MUTED) === 'true';

function ensureContext() {
  if (muted) return null;
  const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextCtor) return null;
  if (!audioCtx) {
    audioCtx = new AudioContextCtor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone({ freq, endFreq = null, duration = 0.12, type = 'triangle', gain = 0.14, delay = 0 }) {
  const ctx = ensureContext();
  if (!ctx) return;

  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
  }

  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.exponentialRampToValueAtTime(gain, now + 0.015);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function isMuted() {
  return muted;
}

export function setMuted(next) {
  muted = Boolean(next);
  localStorage.setItem(STORAGE_KEYS.MUTED, String(muted));
  return muted;
}

export function toggleMute() {
  const next = setMuted(!muted);
  if (!next) playPop();
  return next;
}

export function vibrate(pattern) {
  if (muted) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore browsers that block vibration without gesture.
    }
  }
}

export function playPop() {
  playTone({ freq: 340, endFreq: 680, duration: 0.09, type: 'sine', gain: 0.13 });
}

export function playJoin() {
  playTone({ freq: 440, duration: 0.09, type: 'triangle', gain: 0.12, delay: 0 });
  playTone({ freq: 587.33, duration: 0.12, type: 'triangle', gain: 0.14, delay: 0.07 });
}

export function playSubmit() {
  playTone({ freq: 523.25, duration: 0.09, type: 'triangle', gain: 0.14, delay: 0 });
  playTone({ freq: 659.25, duration: 0.09, type: 'triangle', gain: 0.14, delay: 0.07 });
  playTone({ freq: 783.99, duration: 0.16, type: 'triangle', gain: 0.15, delay: 0.14 });
  vibrate(25);
}

export function playTick(urgent = false) {
  playTone({
    freq: urgent ? 880 : 520,
    endFreq: urgent ? 660 : 480,
    duration: 0.06,
    type: urgent ? 'square' : 'sine',
    gain: urgent ? 0.08 : 0.05
  });
}

export function playBuzzer() {
  playTone({ freq: 210, endFreq: 130, duration: 0.3, type: 'sawtooth', gain: 0.1 });
  vibrate([40, 30, 60]);
}

export function playFlip() {
  playTone({ freq: 260, endFreq: 640, duration: 0.16, type: 'triangle', gain: 0.13 });
  playTone({ freq: 784, duration: 0.18, type: 'sine', gain: 0.12, delay: 0.14 });
  vibrate(20);
}

export function playPoint() {
  playTone({ freq: 659.25, duration: 0.09, type: 'sine', gain: 0.14, delay: 0 });
  playTone({ freq: 987.77, duration: 0.18, type: 'sine', gain: 0.15, delay: 0.08 });
  vibrate(30);
}

export function playFanfare() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, i) => {
    playTone({
      freq,
      duration: i === notes.length - 1 ? 0.42 : 0.13,
      type: 'triangle',
      gain: 0.15,
      delay: i * 0.11
    });
  });
  vibrate([30, 40, 30, 40, 80]);
}

export function playDrumroll(durationMs = 2050) {
  // Accelerating suspense drumroll for Honorable Mentions award reveals.
  const hitCount = 16;
  const timers = [];
  const startDelay = 140;
  const span = Math.max(500, durationMs - startDelay);

  for (let i = 0; i < hitCount; i++) {
    const t = i / (hitCount - 1);
    const progress = 1 - Math.pow(1 - t, 1.7);
    const delayMs = Math.round(startDelay + progress * span);
    const timerId = window.setTimeout(() => {
      const pitch = 144 + t * 112 + (i % 2 === 0 ? 0 : 10);
      playTone({
        freq: pitch,
        endFreq: pitch * 0.75,
        duration: 0.058 - t * 0.014,
        type: 'triangle',
        gain: 0.05 + t * 0.065
      });
    }, delayMs);
    timers.push(timerId);
  }

  return () => {
    for (const id of timers) clearTimeout(id);
    timers.length = 0;
  };
}

/**
 * Accelerating drumroll spanning `durationMs` for the Reveal card pre-flip buildup.
 * Returns a cancel function so advancing early stops remaining hits cleanly.
 */
export function playRevealDrumroll(durationMs = 1900) {
  const hitCount = 16;
  const timers = [];
  const startDelay = 160;
  const span = Math.max(400, durationMs - startDelay);

  for (let i = 0; i < hitCount; i++) {
    const t = i / (hitCount - 1);
    // Ease-out timing curve: starts relaxed, accelerates into a rapid roll near the flip.
    const progress = 1 - Math.pow(1 - t, 1.75);
    const delayMs = Math.round(startDelay + progress * span);
    const timerId = window.setTimeout(() => {
      const pitch = 148 + t * 115 + (i % 2 === 0 ? 0 : 12);
      const gain = 0.045 + t * 0.065;
      playTone({
        freq: pitch,
        endFreq: pitch * 0.74,
        duration: 0.055 - t * 0.015,
        type: 'triangle',
        gain
      });
      if (t > 0.35) {
        playTone({
          freq: 420 + t * 240,
          endFreq: 210,
          duration: 0.024,
          type: 'square',
          gain: 0.012 + t * 0.016
        });
      }
    }, delayMs);
    timers.push(timerId);
  }

  return () => {
    for (const id of timers) clearTimeout(id);
    timers.length = 0;
  };
}

export function playAwardReveal(awardId) {
  if (awardId === 'speed_demon') {
    playTone({ freq: 240, endFreq: 1180, duration: 0.16, type: 'sawtooth', gain: 0.1, delay: 0 });
    playTone({ freq: 880, duration: 0.12, type: 'triangle', gain: 0.14, delay: 0.13 });
    playTone({ freq: 1174.66, duration: 0.26, type: 'triangle', gain: 0.15, delay: 0.22 });
  } else if (awardId === 'master_of_mystery') {
    playTone({ freq: 293.66, duration: 0.14, type: 'sine', gain: 0.12, delay: 0 });
    playTone({ freq: 349.23, duration: 0.14, type: 'sine', gain: 0.12, delay: 0.1 });
    playTone({ freq: 440, duration: 0.16, type: 'triangle', gain: 0.13, delay: 0.2 });
    playTone({ freq: 587.33, duration: 0.34, type: 'sine', gain: 0.14, delay: 0.3 });
  } else if (awardId === 'open_book') {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      playTone({ freq, duration: 0.18, type: 'sine', gain: 0.13, delay: i * 0.07 });
    });
  } else if (awardId === 'usual_suspect') {
    // Camera shutter click + comic brass stab
    playTone({ freq: 1400, endFreq: 320, duration: 0.05, type: 'square', gain: 0.09, delay: 0 });
    playTone({ freq: 220, duration: 0.14, type: 'sawtooth', gain: 0.1, delay: 0.08 });
    playTone({ freq: 277.18, duration: 0.26, type: 'sawtooth', gain: 0.11, delay: 0.18 });
  } else if (awardId === 'mind_reader') {
    [440, 554.37, 659.25, 880, 1108.73].forEach((freq, i) => {
      playTone({ freq, duration: 0.28, type: 'sine', gain: 0.11, delay: i * 0.065 });
    });
  } else if (awardId === 'biggest_fan') {
    [587.33, 739.99, 880, 1174.66].forEach((freq, i) => {
      playTone({ freq, duration: 0.16, type: 'triangle', gain: 0.13, delay: i * 0.08 });
    });
  } else if (awardId === 'honorable_mentions_intro') {
    // Upbeat comic game-show bumper jingle
    const notes = [392.0, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      playTone({
        freq,
        duration: i === notes.length - 1 ? 0.42 : 0.12,
        type: 'triangle',
        gain: 0.14,
        delay: i * 0.085
      });
    });
  } else if (awardId === 'final_leaderboard_intro') {
    // Dramatic gala timpani swell + golden brass chord
    [0, 0.16, 0.3, 0.42].forEach((d, idx) => {
      playTone({ freq: 130 + idx * 18, endFreq: 95, duration: 0.1, type: 'triangle', gain: 0.1, delay: d });
    });
    [261.63, 392.0, 523.25, 659.25, 783.99].forEach((freq) => {
      playTone({ freq, duration: 0.65, type: 'triangle', gain: 0.09, delay: 0.52 });
    });
  } else {
    playFanfare();
    return;
  }
  vibrate([25, 35, 50]);
}
