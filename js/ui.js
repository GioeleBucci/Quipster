import { createAvatarSvg } from './avatars.js';
import { getAvatar, MAX_PROMPT_LENGTH } from './constants.js';
import { LANGUAGE_OPTIONS, t } from './i18n.js';
import {
  createArrowLeftIcon,
  createArrowRightIcon,
  createCheckmarkIcon,
  createTutorialPodiumSvg,
  createTutorialWriteSvg
} from './icons.js';
import { playPop } from './sound.js';

let qrModulePromise = null;
function loadQrModule() {
  if (!qrModulePromise) {
    qrModulePromise = import('./qrcode.js');
  }
  return qrModulePromise;
}

/**
 * Safe DOM element builder. Never uses innerHTML; all strings become text nodes.
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);

  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      if (key === 'className') {
        node.className = val;
      } else if (key === 'dataset') {
        for (const [dk, dv] of Object.entries(val)) {
          if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
        }
      } else if (key === 'style' && typeof val === 'object') {
        Object.assign(node.style, val);
      } else if (key.startsWith('on') && typeof val === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (val === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(val));
      }
    }
  }

  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else if (child instanceof Node) {
      node.appendChild(child);
    }
  }

  return node;
}

export function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/**
 * Render prompt text into `node`, replacing any run of 2+ underscores (e.g. `___`)
 * with a continuous inline fill-in-the-blank line. Never uses innerHTML.
 */
export function setPromptText(node, text) {
  clearNode(node);
  const parts = String(text || '').split(/(_{2,})/);
  for (const part of parts) {
    if (!part) continue;
    if (/^_{2,}$/.test(part)) {
      node.appendChild(
        el('span', { className: 'prompt-blank', 'aria-label': '___' })
      );
    } else {
      node.appendChild(document.createTextNode(part));
    }
  }
  return node;
}

export function createAvatarBadge(avatarIndex, size = 'md') {
  const av = getAvatar(avatarIndex);
  return el(
    'span',
    {
      className: `avatar avatar--${size}`,
      style: { '--player-color': av.color },
      role: 'img',
      'aria-label': av.label
    },
    createAvatarSvg(av.id)
  );
}

export function createPlayerTag(player, { isMe = false, isHost = false, size = 'sm' } = {}) {
  const av = getAvatar(player?.avatar);
  const name = player?.name || t('player.unknown');
  const tag = el(
    'span',
    {
      className: `player-tag player-tag--${size}`,
      style: { '--player-color': av.color }
    },
    createAvatarBadge(player?.avatar, size),
    el(
      'span',
      {
        className: isHost ? 'player-tag__name player-tag__name--host' : 'player-tag__name',
        title: isHost ? t('player.hostTitle') : null,
        'aria-label': isHost ? `${name} (${t('player.hostTitle')})` : null
      },
      name
    )
  );

  if (isMe) {
    tag.appendChild(el('span', { className: 'mini-badge mini-badge--cyan' }, t('player.you')));
  }
  return tag;
}

export function createLanguageToggle({ value, onChange, ariaLabel }) {
  const group = el('div', {
    className: 'lang-toggle',
    role: 'radiogroup',
    'aria-label': ariaLabel || t('lobby.language')
  });

  for (const opt of LANGUAGE_OPTIONS) {
    const active = opt.code === value;
    group.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: `lang-toggle__btn ${active ? 'is-active' : ''}`,
          role: 'radio',
          'aria-checked': String(active),
          onClick: () => {
            if (opt.code !== value && typeof onChange === 'function') {
              onChange(opt.code);
            }
          }
        },
        el('span', { 'aria-hidden': 'true' }, opt.flag),
        el('span', {}, opt.label)
      )
    );
  }

  return group;
}

export function createTimerBar() {
  const fill = el('div', { className: 'timer__fill' });
  const label = el('span', { className: 'timer__seconds' }, '--s');
  const wrap = el(
    'div',
    { className: 'timer', role: 'timer', 'aria-live': 'off' },
    el('div', { className: 'timer__track' }, fill),
    label
  );

  return {
    node: wrap,
    update(remainingMs, durationSec) {
      const totalMs = Math.max(1000, (durationSec || 1) * 1000);
      const clampedMs = Math.max(0, Math.min(totalMs, remainingMs));
      const pct = (clampedMs / totalMs) * 100;
      const secs = Math.ceil(clampedMs / 1000);

      fill.style.width = `${pct.toFixed(1)}%`;
      label.textContent = `${secs}s`;

      const isWarn = secs <= 12 && secs > 5;
      const isDanger = secs <= 5 && secs > 0;
      const isExpired = secs <= 0;

      wrap.classList.toggle('timer--warn', isWarn);
      wrap.classList.toggle('timer--danger', isDanger);
      wrap.classList.toggle('timer--expired', isExpired);
      return secs;
    }
  };
}

export function showToast(message, variant = 'info', durationMs = 3400) {
  const region = document.getElementById('toast-region');
  if (!region) return;

  const toast = el('div', { className: `toast toast--${variant}`, role: 'status' }, message);
  region.appendChild(toast);

  window.setTimeout(() => {
    toast.classList.add('toast--leaving');
    window.setTimeout(() => toast.remove(), 260);
  }, durationMs);
}

export function showConfirmModal({ title, body, confirmLabel, cancelLabel }) {
  const backdrop = document.getElementById('modal-backdrop');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const confirmBtn = document.getElementById('modal-confirm');
  const cancelBtn = document.getElementById('modal-cancel');

  if (!backdrop) return Promise.resolve(false);

  titleEl.textContent = title;
  bodyEl.textContent = body;
  confirmBtn.textContent = confirmLabel || t('app.modalConfirm');
  cancelBtn.textContent = cancelLabel || t('app.modalCancel');
  backdrop.classList.remove('hidden');

  return new Promise((resolve) => {
    const cleanup = (result) => {
      backdrop.classList.add('hidden');
      confirmBtn.removeEventListener('click', onConfirm);
      cancelBtn.removeEventListener('click', onCancel);
      backdrop.removeEventListener('click', onBackdrop);
      window.removeEventListener('keydown', onKey);
      resolve(result);
    };

    const onConfirm = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onBackdrop = (e) => {
      if (e.target === backdrop) cleanup(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') cleanup(false);
    };

    confirmBtn.addEventListener('click', onConfirm);
    cancelBtn.addEventListener('click', onCancel);
    backdrop.addEventListener('click', onBackdrop);
    window.addEventListener('keydown', onKey);
    confirmBtn.focus();
  });
}

export function showQrModal({ url, code }) {
  const backdrop = document.getElementById('qr-modal-backdrop');
  const titleEl = document.getElementById('qr-modal-title');
  const subtitleEl = document.getElementById('qr-modal-subtitle');
  const frameEl = document.getElementById('qr-modal-frame');
  const codeEl = document.getElementById('qr-modal-code');
  const urlEl = document.getElementById('qr-modal-url');
  const closeBtn = document.getElementById('qr-modal-close');
  const doneBtn = document.getElementById('qr-modal-done');

  if (!backdrop || !frameEl) return;

  titleEl.textContent = t('lobby.qrTitle');
  subtitleEl.textContent = t('lobby.qrSubtitle');
  codeEl.textContent = t('app.roomPill', { code });
  urlEl.textContent = url;
  closeBtn.setAttribute('aria-label', t('app.close'));
  doneBtn.textContent = t('app.close');

  clearNode(frameEl);
  backdrop.classList.remove('hidden');

  let closed = false;
  loadQrModule()
    .then(({ createQrSvg }) => {
      if (closed) return;
      clearNode(frameEl);
      frameEl.appendChild(createQrSvg(url, { label: t('lobby.qrAria', { code }) }));
    })
    .catch((err) => {
      console.error('Could not load QR code generator:', err);
    });

  const cleanup = () => {
    closed = true;
    backdrop.classList.add('hidden');
    closeBtn.removeEventListener('click', cleanup);
    doneBtn.removeEventListener('click', cleanup);
    backdrop.removeEventListener('click', onBackdrop);
    window.removeEventListener('keydown', onKey);
  };
  const onBackdrop = (e) => {
    if (e.target === backdrop) cleanup();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') cleanup();
  };

  closeBtn.addEventListener('click', cleanup);
  doneBtn.addEventListener('click', cleanup);
  backdrop.addEventListener('click', onBackdrop);
  window.addEventListener('keydown', onKey);
  closeBtn.focus();
}

function buildTutorialVisual(stepIndex) {
  if (stepIndex === 0) {
    return el('div', { className: 'help-visual' }, createTutorialWriteSvg());
  }

  if (stepIndex === 1) {
    // Mini interactive-style schematic showing answer card -> matched player chip
    const sampleAv = getAvatar(3);
    return el(
      'div',
      { className: 'help-visual help-visual--guess', 'aria-hidden': 'true' },
      el(
        'div',
        { className: 'help-mini-card' },
        el('span', { className: 'help-mini-card__num' }, '#1'),
        el('span', { className: 'help-mini-card__text' }, t('help.step2.sampleAnswer'))
      ),
      el('div', { className: 'help-mini-arrow' }, '↓'),
      el(
        'div',
        { className: 'help-mini-chip', style: { '--player-color': sampleAv.color } },
        createAvatarBadge(sampleAv.id, 'sm'),
        el('span', { className: 'help-mini-chip__name' }, 'Sofia'),
        el('span', { className: 'help-mini-chip__check' }, '✓')
      )
    );
  }

  if (stepIndex === 2) {
    // Score & Speed bonus graphic showcasing the actual merged green pill
    return el(
      'div',
      { className: 'help-visual help-visual--score', 'aria-hidden': 'true' },
      el(
        'div',
        { className: 'help-score-hero' },
        el('span', { className: 'help-score-spark help-score-spark--1' }, '✦'),
        el(
          'span',
          { className: 'delta-pill help-score-pill' },
          el('span', {}, '+100'),
          el(
            'span',
            { className: 'delta-pill__speed' },
            el('span', { className: 'delta-pill__bolt' }, '⚡'),
            '+30'
          )
        ),
        el('span', { className: 'help-score-spark help-score-spark--2' }, '★')
      ),
      el(
        'div',
        { className: 'help-score-chips' },
        el('span', { className: 'help-score-chip help-score-chip--base' }, t('help.step3.chipBase')),
        el('span', { className: 'help-score-chip help-score-chip--speed' }, t('help.step3.chipSpeed'))
      )
    );
  }

  return el('div', { className: 'help-visual' }, createTutorialPodiumSvg());
}

export function showHelpModal() {
  const backdrop = document.getElementById('help-modal-backdrop');
  const eyebrowEl = document.getElementById('help-modal-eyebrow');
  const bodyEl = document.getElementById('help-modal-body');
  const closeBtn = document.getElementById('help-modal-close');
  const prevBtn = document.getElementById('help-modal-prev');
  const nextBtn = document.getElementById('help-modal-next');
  const dotsEl = document.getElementById('help-modal-dots');

  if (!backdrop || !bodyEl) return;

  const totalSteps = 4;
  let stepIndex = 0;

  function renderStep() {
    const stepNum = stepIndex + 1;
    const isFirst = stepIndex === 0;
    const isLast = stepIndex === totalSteps - 1;

    eyebrowEl.textContent = t('help.eyebrow', { step: stepNum, total: totalSteps });
    closeBtn.setAttribute('aria-label', t('app.close'));

    clearNode(bodyEl);
    bodyEl.appendChild(
      el(
        'div',
        { className: 'help-slide' },
        buildTutorialVisual(stepIndex),
        el('h2', { id: 'help-modal-title', className: 'help-slide__title' }, t(`help.step${stepNum}.title`)),
        el('p', { className: 'help-slide__text' }, t(`help.step${stepNum}.body`))
      )
    );

    prevBtn.disabled = isFirst;
    prevBtn.classList.toggle('is-hidden-slot', isFirst);
    prevBtn.setAttribute('aria-hidden', String(isFirst));
    prevBtn.tabIndex = isFirst ? -1 : 0;
    prevBtn.setAttribute('aria-label', t('help.prevAria'));
    clearNode(prevBtn);
    prevBtn.appendChild(createArrowLeftIcon());

    clearNode(nextBtn);
    nextBtn.appendChild(isLast ? createCheckmarkIcon() : createArrowRightIcon());
    nextBtn.classList.toggle('btn--cyan', !isLast);
    nextBtn.classList.toggle('help-nav-btn--done', isLast);
    nextBtn.setAttribute('aria-label', isLast ? t('help.doneAria') : t('help.nextAria'));

    clearNode(dotsEl);
    for (let i = 0; i < totalSteps; i++) {
      const active = i === stepIndex;
      dotsEl.appendChild(
        el('button', {
          type: 'button',
          className: `help-dot ${active ? 'is-active' : ''}`,
          role: 'tab',
          'aria-selected': String(active),
          'aria-label': t('help.dotAria', { step: i + 1, total: totalSteps }),
          onClick: () => {
            if (i === stepIndex) return;
            playPop();
            stepIndex = i;
            renderStep();
          }
        })
      );
    }
  }

  const cleanup = () => {
    backdrop.classList.add('hidden');
    closeBtn.removeEventListener('click', onClose);
    prevBtn.removeEventListener('click', onPrev);
    nextBtn.removeEventListener('click', onNext);
    backdrop.removeEventListener('click', onBackdrop);
    window.removeEventListener('keydown', onKey);
  };

  const onClose = () => {
    playPop();
    cleanup();
  };
  const onPrev = () => {
    if (stepIndex <= 0) return;
    playPop();
    stepIndex -= 1;
    renderStep();
  };
  const onNext = () => {
    playPop();
    if (stepIndex >= totalSteps - 1) {
      cleanup();
      return;
    }
    stepIndex += 1;
    renderStep();
  };
  const onBackdrop = (e) => {
    if (e.target === backdrop) cleanup();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      cleanup();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onPrev();
    }
  };

  closeBtn.addEventListener('click', onClose);
  prevBtn.addEventListener('click', onPrev);
  nextBtn.addEventListener('click', onNext);
  backdrop.addEventListener('click', onBackdrop);
  window.addEventListener('keydown', onKey);

  renderStep();
  backdrop.classList.remove('hidden');
  nextBtn.focus();
}

function legacyCopyText(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    ta.style.fontSize = '16px';
    document.body.appendChild(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

/**
 * Reliable cross-platform clipboard copy (desktop + iOS Safari + Android Chrome/Firefox).
 * Tries Clipboard API on secure contexts and falls back to synchronous execCommand('copy').
 */
export async function copyTextToClipboard(text) {
  const value = String(text || '');
  if (!value) return false;
  if (
    window.isSecureContext &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall back to legacy copy below.
    }
  }
  return legacyCopyText(value);
}

export function sanitizePlayerName(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
}

export function sanitizeAnswerText(raw) {
  return String(raw || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 140);
}

export function sanitizePromptText(raw) {
  return String(raw || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, MAX_PROMPT_LENGTH);
}

/**
 * Toggle the full-screen red side vignette shown when <= 10s remain and player hasn't submitted.
 * @param {'none' | 'warn' | 'critical'} level
 */
export function setUrgencyLevel(level = 'none') {
  const node = document.getElementById('urgency-vignette');
  if (!node) return;
  node.classList.toggle('is-warn', level === 'warn');
  node.classList.toggle('is-critical', level === 'critical');
}

export function createFinalMultiplierPill() {
  return el('span', { className: 'multiplier-pill' }, t('round.finalMultiplier'));
}

export function createPromptAuthorBadge(authorUid, playersByUid) {
  if (!authorUid) return null;
  const author = playersByUid?.get?.(authorUid) || null;
  if (!author) return null;
  const av = getAvatar(author.avatar);
  return el(
    'span',
    {
      className: 'prompt-author-badge',
      style: { '--player-color': av.color }
    },
    createAvatarBadge(author.avatar, 'xs'),
    el('span', {}, t('round.promptBy', { name: author.name }))
  );
}

/**
 * Sort players by descending score (tie-broken alphabetically) and assign
 * standard competition ranks (1, 1, 3, ...) so tied scores share the same rank.
 */
export function rankPlayersByScore(players, scores = {}) {
  const sorted = [...players].sort((a, b) => {
    const sa = scores?.[a.uid] ?? 0;
    const sb = scores?.[b.uid] ?? 0;
    return sb - sa || a.name.localeCompare(b.name);
  });

  let prevScore = null;
  let prevRank = 0;
  return sorted.map((player, idx) => {
    const score = scores?.[player.uid] ?? 0;
    const rank = idx > 0 && score === prevScore ? prevRank : idx + 1;
    prevScore = score;
    prevRank = rank;
    return { player, score, rank };
  });
}
