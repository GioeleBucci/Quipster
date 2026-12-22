import { createAvatarSvg } from './avatars.js';
import { getAvatar } from './constants.js';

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
  const tag = el(
    'span',
    {
      className: `player-tag player-tag--${size}`,
      style: { '--player-color': av.color }
    },
    createAvatarBadge(player?.avatar, size),
    el('span', { className: 'player-tag__name' }, player?.name || 'Unknown')
  );

  if (isMe) {
    tag.appendChild(el('span', { className: 'mini-badge mini-badge--cyan' }, 'YOU'));
  }
  if (isHost) {
    tag.appendChild(el('span', { className: 'mini-badge mini-badge--yellow', title: 'Room Host' }, '★ HOST'));
  }
  return tag;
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

export function showConfirmModal({ title, body, confirmLabel = 'Confirm', cancelLabel = 'Cancel' }) {
  const backdrop = document.getElementById('modal-backdrop');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const confirmBtn = document.getElementById('modal-confirm');
  const cancelBtn = document.getElementById('modal-cancel');

  if (!backdrop) return Promise.resolve(false);

  titleEl.textContent = title;
  bodyEl.textContent = body;
  confirmBtn.textContent = confirmLabel;
  cancelBtn.textContent = cancelLabel;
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
