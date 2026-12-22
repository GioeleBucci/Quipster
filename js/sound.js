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
