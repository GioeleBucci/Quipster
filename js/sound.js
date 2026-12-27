import { STORAGE_KEYS } from './constants.js';

let audioCtx = null;
let muted = localStorage.getItem(STORAGE_KEYS.MUTED) === 'true';
const muteListeners = new Set();

export function onMuteChange(fn) {
  muteListeners.add(fn);
  return () => muteListeners.delete(fn);
}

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

function playTone({
  freq,
  endFreq = null,
  duration = 0.12,
  type = 'triangle',
  gain = 0.14,
  delay = 0,
  filterFreq = null
}) {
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

  if (filterFreq !== null) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    osc.connect(filter);
    filter.connect(amp);
  } else {
    osc.connect(amp);
  }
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
  for (const fn of muteListeners) {
    try {
      fn(muted);
    } catch {
      // Ignore subscriber errors.
    }
  }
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

/**
 * Escalating 10-second urgency countdown tick for unsubmitted players.
 * 10..6s: crisp clock tick; 5..1s: sharper rising urgent tick with double-accent on final 3s.
 */
export function playCountdownTick(secsLeft) {
  const s = Math.max(1, Math.min(10, Number(secsLeft) || 1));
  const critical = s <= 5;
  const urgencyRatio = (10 - s) / 9; // 0 at 10s -> 1 at 1s
  const baseFreq = critical ? 840 + (5 - s) * 75 : 560 + urgencyRatio * 140;

  playTone({
    freq: baseFreq,
    endFreq: baseFreq * 0.72,
    duration: critical ? 0.065 : 0.055,
    type: critical ? 'square' : 'triangle',
    gain: critical ? 0.09 + (5 - s) * 0.008 : 0.075,
    filterFreq: critical ? 2400 : 1800
  });

  if (s <= 3) {
    // Urgent secondary tick pulse in the final 3 seconds
    playTone({
      freq: baseFreq * 1.25,
      endFreq: baseFreq * 0.9,
      duration: 0.045,
      type: 'sine',
      gain: 0.07,
      delay: 0.14
    });
    vibrate(18);
  }
}

export function playAvatarSelect(avatarId = 0) {
  const pentatonic = [392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 783.99, 880.0];
  const base = pentatonic[Math.abs(Number(avatarId) || 0) % pentatonic.length];
  playTone({ freq: base * 0.85, endFreq: base * 1.15, duration: 0.09, type: 'triangle', gain: 0.13 });
  playTone({ freq: base * 1.5, duration: 0.08, type: 'sine', gain: 0.09, delay: 0.05 });
}

export function playGameStart() {
  const notes = [392.0, 523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, i) => {
    playTone({
      freq,
      duration: i === notes.length - 1 ? 0.28 : 0.1,
      type: 'triangle',
      gain: 0.13,
      delay: i * 0.075
    });
  });
  vibrate([20, 30, 35]);
}

export function playPhaseStart() {
  playTone({ freq: 440, endFreq: 554.37, duration: 0.09, type: 'triangle', gain: 0.11, delay: 0 });
  playTone({ freq: 659.25, duration: 0.14, type: 'sine', gain: 0.12, delay: 0.075 });
}

export function playFinalRoundHype() {
  const playPower = (freq, delay, duration, gain = 0.09) => {
    playTone({ freq, duration, type: 'sawtooth', gain: gain * 0.55, delay, filterFreq: 1900 });
    playTone({ freq, duration, type: 'triangle', gain, delay });
  };
  playPower(392.0, 0, 0.12, 0.1);
  playPower(523.25, 0.11, 0.12, 0.11);
  playPower(659.25, 0.22, 0.14, 0.11);
  playPower(783.99, 0.35, 0.36, 0.12);
  playTone({ freq: 1046.5, duration: 0.32, type: 'sine', gain: 0.08, delay: 0.37 });
  vibrate([25, 35, 50]);
}

export function playPromptCue() {
  [523.25, 659.25, 783.99, 987.77].forEach((freq, i) => {
    playTone({ freq, duration: 0.18, type: 'sine', gain: 0.11, delay: i * 0.07 });
  });
}

export function playPromptChosen() {
  playTone({ freq: 440, endFreq: 880, duration: 0.14, type: 'triangle', gain: 0.13, delay: 0 });
  playTone({ freq: 659.25, duration: 0.14, type: 'triangle', gain: 0.13, delay: 0.1 });
  playTone({ freq: 880, duration: 0.26, type: 'sine', gain: 0.14, delay: 0.2 });
  vibrate([25, 35, 35]);
}

export function playAssign() {
  playTone({ freq: 420, endFreq: 760, duration: 0.07, type: 'triangle', gain: 0.12 });
  playTone({ freq: 840, duration: 0.055, type: 'sine', gain: 0.08, delay: 0.04 });
}

export function playUnassign() {
  playTone({ freq: 520, endFreq: 280, duration: 0.08, type: 'sine', gain: 0.1 });
}

export function playAllMatched() {
  [523.25, 659.25, 783.99].forEach((freq, i) => {
    playTone({ freq, duration: 0.13, type: 'triangle', gain: 0.11, delay: i * 0.06 });
  });
}

export function playPlayerDone() {
  playTone({ freq: 740, endFreq: 880, duration: 0.06, type: 'sine', gain: 0.065 });
}

export function playRankUp() {
  // Bright ascending slide + sparkle chime when climbing the partial leaderboard
  playTone({ freq: 330, endFreq: 880, duration: 0.26, type: 'triangle', gain: 0.12, delay: 0 });
  playTone({ freq: 783.99, duration: 0.12, type: 'sine', gain: 0.12, delay: 0.18 });
  playTone({ freq: 1046.5, duration: 0.22, type: 'sine', gain: 0.13, delay: 0.26 });
  vibrate(25);
}

export function playRankDown() {
  // Playful descending slide when dropping in the partial leaderboard
  playTone({ freq: 540, endFreq: 210, duration: 0.3, type: 'triangle', gain: 0.11, delay: 0 });
  playTone({ freq: 260, endFreq: 175, duration: 0.18, type: 'sine', gain: 0.09, delay: 0.14 });
}

export function playSpeedBonus() {
  // Electric zap for speed bonus pills
  playTone({ freq: 620, endFreq: 1480, duration: 0.11, type: 'sawtooth', gain: 0.075, filterFreq: 2400 });
  playTone({ freq: 1174.66, duration: 0.14, type: 'sine', gain: 0.11, delay: 0.08 });
}

export function playCardWin() {
  playTone({ freq: 659.25, duration: 0.09, type: 'sine', gain: 0.14, delay: 0 });
  playTone({ freq: 880.0, duration: 0.1, type: 'sine', gain: 0.14, delay: 0.075 });
  playTone({ freq: 1174.66, duration: 0.2, type: 'triangle', gain: 0.14, delay: 0.15 });
  vibrate(30);
}

export function playCardMiss() {
  playTone({ freq: 270, endFreq: 195, duration: 0.18, type: 'triangle', gain: 0.1 });
}

export function playZeroWinners() {
  // Comedic "whomp-whomp" when nobody guessed the author
  playTone({ freq: 311.13, endFreq: 293.66, duration: 0.18, type: 'sawtooth', gain: 0.08, delay: 0, filterFreq: 1200 });
  playTone({ freq: 277.18, endFreq: 210.0, duration: 0.34, type: 'sawtooth', gain: 0.085, delay: 0.2, filterFreq: 1100 });
}

export function playAllWinners() {
  // Big celebratory sparkle chord when everyone nailed the author
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
    playTone({
      freq,
      duration: i === 4 ? 0.34 : 0.13,
      type: i % 2 === 0 ? 'triangle' : 'sine',
      gain: 0.13,
      delay: i * 0.065
    });
  });
  vibrate([25, 30, 45]);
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
    // Royal gala timpani roll + brass trumpet fanfare + grand finale chord & shimmer
    const playBrass = (freq, delay, duration, gain = 0.09) => {
      playTone({ freq, duration, type: 'sawtooth', gain: gain * 0.65, delay, filterFreq: 1950 });
      playTone({ freq, duration, type: 'triangle', gain, delay });
    };

    // Accelerating timpani pickup
    [0, 0.13, 0.24, 0.33, 0.41].forEach((d, idx) => {
      playTone({
        freq: 122 + idx * 14,
        endFreq: 86,
        duration: 0.11,
        type: 'triangle',
        gain: 0.095 + idx * 0.012,
        delay: d
      });
    });

    // Heroic trumpet call: G4 -> C5 -> E5 -> G5 -> E5 -> C6!
    playBrass(392.0, 0.46, 0.14, 0.095);
    playBrass(523.25, 0.58, 0.14, 0.105);
    playBrass(659.25, 0.7, 0.14, 0.11);
    playBrass(783.99, 0.82, 0.24, 0.115);
    playBrass(659.25, 1.04, 0.12, 0.1);

    // Grand multi-octave finale chord with bass timpani hit
    playTone({ freq: 130.81, endFreq: 98.0, duration: 0.32, type: 'triangle', gain: 0.14, delay: 1.15 });
    [
      { freq: 261.63, gain: 0.065 },
      { freq: 392.0, gain: 0.065 },
      { freq: 523.25, gain: 0.085 },
      { freq: 659.25, gain: 0.08 },
      { freq: 783.99, gain: 0.08 },
      { freq: 1046.5, gain: 0.095 }
    ].forEach(({ freq, gain }) => {
      playBrass(freq, 1.15, 0.95, gain);
    });

    // Sparkling high gala glints over the sustained chord
    [
      { freq: 1567.98, delay: 1.24 },
      { freq: 2093.0, delay: 1.35 },
      { freq: 2637.02, delay: 1.48 }
    ].forEach(({ freq, delay }) => {
      playTone({ freq, duration: 0.36, type: 'sine', gain: 0.045, delay });
    });

    vibrate([30, 35, 30, 35, 45, 50, 110]);
    return;
  } else {
    playFanfare();
    return;
  }
  vibrate([25, 35, 50]);
}
