import { createAvatarSvg } from '../avatars.js';
import {
  AVATARS,
  AWARD_IDS,
  AWARD_REVEAL_DELAY_MS,
  getAvatar
} from '../constants.js';
import { advanceAwardStep } from '../host.js';
import { t } from '../i18n.js';
import { playAwardReveal, playDrumroll, playPop } from '../sound.js';
import { isHost, state } from '../state.js';
import { clearNode, el, showToast } from '../ui.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const AWARD_META = {
  speed_demon: { emoji: '⚡', index: 1 },
  master_of_mystery: { emoji: '🕵️', index: 2 },
  open_book: { emoji: '📖', index: 3 },
  usual_suspect: { emoji: '🎭', index: 4 },
  mind_reader: { emoji: '🧠', index: 5 },
  biggest_fan: { emoji: '💞', index: 6 }
};

const PREVIEW_SAMPLE_NAMES = [
  'Marco',
  'Sofia',
  'Alex',
  'Maya',
  'Leo',
  'Chloe',
  'Sam',
  'Elena'
];

function svgNode(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c) node.appendChild(c);
  }
  return node;
}

function createLightningBoltSvg(className) {
  return svgNode(
    'svg',
    { viewBox: '0 0 64 120', class: className, 'aria-hidden': 'true' },
    svgNode('polygon', {
      points: '38,2 8,66 30,66 18,118 58,48 35,48',
      fill: '#ffe640',
      stroke: '#120829',
      'stroke-width': 4,
      'stroke-linejoin': 'round'
    })
  );
}

function createFloatingPageSvg(className) {
  return svgNode(
    'svg',
    { viewBox: '0 0 72 88', class: className, 'aria-hidden': 'true' },
    svgNode('rect', {
      x: 4,
      y: 4,
      width: 64,
      height: 80,
      rx: 8,
      fill: '#fffdf4',
      stroke: '#120829',
      'stroke-width': 3.5
    }),
    svgNode('line', { x1: 16, y1: 24, x2: 56, y2: 24, stroke: '#5cb7cc', 'stroke-width': 4, 'stroke-linecap': 'round' }),
    svgNode('line', { x1: 16, y1: 38, x2: 52, y2: 38, stroke: '#8fd7e8', 'stroke-width': 4, 'stroke-linecap': 'round' }),
    svgNode('line', { x1: 16, y1: 52, x2: 46, y2: 52, stroke: '#8fd7e8', 'stroke-width': 4, 'stroke-linecap': 'round' }),
    svgNode('line', { x1: 16, y1: 66, x2: 38, y2: 66, stroke: '#f5b841', 'stroke-width': 4, 'stroke-linecap': 'round' })
  );
}

function createDustCloudSvg(className) {
  return svgNode(
    'svg',
    { viewBox: '0 0 90 48', class: className, 'aria-hidden': 'true' },
    svgNode('path', {
      d: 'M14 40 C6 40 4 30 12 26 C11 16 24 10 34 16 C40 6 58 8 60 20 C72 18 82 28 74 38 Z',
      fill: '#fff9eb',
      stroke: '#120829',
      'stroke-width': 3.5,
      'stroke-linejoin': 'round'
    })
  );
}

function createSweatDropSvg(className) {
  return svgNode(
    'svg',
    { viewBox: '0 0 32 46', class: className, 'aria-hidden': 'true' },
    svgNode('path', {
      d: 'M16 3 C16 3 29 20 29 30 C29 37.5 23.2 43 16 43 C8.8 43 3 37.5 3 30 C3 20 16 3 16 3 Z',
      fill: '#4ce4ff',
      stroke: '#120829',
      'stroke-width': 3,
      'stroke-linejoin': 'round'
    }),
    svgNode('path', {
      d: 'M11 27 C10 31 12 35 15 36',
      fill: 'none',
      stroke: '#ffffff',
      'stroke-width': 2.5,
      'stroke-linecap': 'round'
    })
  );
}

function createAwardBackdrop(awardId) {
  const backdrop = el('div', {
    className: `award-backdrop award-backdrop--${awardId}`,
    'aria-hidden': 'true'
  });

  if (awardId === 'speed_demon') {
    backdrop.append(
      el('div', { className: 'abg-speed-rays' }),
      el('div', { className: 'abg-speed-streaks' }),
      createLightningBoltSvg('abg-bolt abg-bolt--1'),
      createLightningBoltSvg('abg-bolt abg-bolt--2'),
      createLightningBoltSvg('abg-bolt abg-bolt--3'),
      createLightningBoltSvg('abg-bolt abg-bolt--4')
    );
  } else if (awardId === 'master_of_mystery') {
    backdrop.append(
      el('div', { className: 'abg-noir-vignette' }),
      el('div', { className: 'abg-searchlight abg-searchlight--left' }),
      el('div', { className: 'abg-searchlight abg-searchlight--right' }),
      el('div', { className: 'abg-smoke abg-smoke--1' }),
      el('div', { className: 'abg-smoke abg-smoke--2' }),
      el('span', { className: 'abg-qmark abg-qmark--1' }, '?'),
      el('span', { className: 'abg-qmark abg-qmark--2' }, '?'),
      el('span', { className: 'abg-qmark abg-qmark--3' }, '?'),
      el('span', { className: 'abg-qmark abg-qmark--4' }, '?')
    );
  } else if (awardId === 'open_book') {
    backdrop.append(
      el('div', { className: 'abg-sun-halo' }),
      createFloatingPageSvg('abg-page abg-page--1'),
      createFloatingPageSvg('abg-page abg-page--2'),
      createFloatingPageSvg('abg-page abg-page--3'),
      el('span', { className: 'abg-quote abg-quote--1' }, '“'),
      el('span', { className: 'abg-quote abg-quote--2' }, '”'),
      el('span', { className: 'abg-spark abg-spark--1' }, '✦'),
      el('span', { className: 'abg-spark abg-spark--2' }, '✦')
    );
  } else if (awardId === 'usual_suspect') {
    const chart = el('div', { className: 'abg-lineup-chart' });
    const heights = ["6'6\"", "6'3\"", "6'0\"", "5'9\"", "5'6\"", "5'3\"", "5'0\"", "4'9\"", "4'6\""];
    for (const h of heights) {
      chart.appendChild(
        el(
          'div',
          { className: 'abg-lineup-row' },
          el('span', { className: 'abg-lineup-mark' }, h),
          el('span', { className: 'abg-lineup-mark' }, h)
        )
      );
    }
    backdrop.append(
      chart,
      el('div', { className: 'abg-siren abg-siren--red' }),
      el('div', { className: 'abg-siren abg-siren--blue' }),
      el('div', { className: 'abg-camera-flash' })
    );
  } else if (awardId === 'mind_reader') {
    backdrop.append(
      el('div', { className: 'abg-aurora' }),
      el('div', { className: 'abg-telepathy-ring abg-telepathy-ring--1' }),
      el('div', { className: 'abg-telepathy-ring abg-telepathy-ring--2' }),
      el('div', { className: 'abg-telepathy-ring abg-telepathy-ring--3' }),
      el('div', { className: 'abg-telepathy-ring abg-telepathy-ring--4' }),
      el('span', { className: 'abg-star abg-star--1' }, '✦'),
      el('span', { className: 'abg-star abg-star--2' }, '✧'),
      el('span', { className: 'abg-star abg-star--3' }, '✦'),
      el('span', { className: 'abg-star abg-star--4' }, '✧'),
      el('span', { className: 'abg-star abg-star--5' }, '✦'),
      el('span', { className: 'abg-star abg-star--6' }, '✧')
    );
  } else if (awardId === 'biggest_fan') {
    backdrop.append(
      el('div', { className: 'abg-fan-rays' }),
      el('span', { className: 'abg-heart abg-heart--1' }, '💖'),
      el('span', { className: 'abg-heart abg-heart--2' }, '♥'),
      el('span', { className: 'abg-heart abg-heart--3' }, '💖'),
      el('span', { className: 'abg-heart abg-heart--4' }, '✦'),
      el('span', { className: 'abg-heart abg-heart--5' }, '♥'),
      el('span', { className: 'abg-heart abg-heart--6' }, '💖'),
      el('span', { className: 'abg-heart abg-heart--7' }, '✦')
    );
  }

  return backdrop;
}

function createAvatarShowcase(award, winner, target) {
  const awardId = award.id;
  const av = getAvatar(winner?.avatar);
  const stage = el('div', {
    className: `award-stage award-stage--${awardId}`,
    style: { '--winner-color': av.color }
  });

  if (awardId === 'speed_demon') {
    stage.append(
      el('div', { className: 'speed-teaser' }, '⚡'),
      el(
        'div',
        { className: 'speed-runner' },
        el('div', { className: 'speed-ghost speed-ghost--2', 'aria-hidden': 'true' }, createAvatarSvg(av.id, 'award-avatar-svg')),
        el('div', { className: 'speed-ghost speed-ghost--1', 'aria-hidden': 'true' }, createAvatarSvg(av.id, 'award-avatar-svg')),
        el(
          'div',
          { className: 'award-avatar-frame award-avatar-frame--speed' },
          createAvatarSvg(av.id, 'award-avatar-svg')
        ),
        createDustCloudSvg('speed-dust'),
        el('span', { className: 'speed-spark speed-spark--1', 'aria-hidden': 'true' }, '⚡'),
        el('span', { className: 'speed-spark speed-spark--2', 'aria-hidden': 'true' }, '✦'),
        el('span', { className: 'speed-spark speed-spark--3', 'aria-hidden': 'true' }, '⚡')
      )
    );
  } else if (awardId === 'master_of_mystery') {
    stage.append(
      el('div', { className: 'mystery-spotlight-cone', 'aria-hidden': 'true' }),
      el(
        'div',
        { className: 'mystery-figure' },
        el(
          'div',
          { className: 'award-avatar-frame award-avatar-frame--mystery' },
          createAvatarSvg(av.id, 'award-avatar-svg')
        ),
        el('span', { className: 'mystery-q-overlay', 'aria-hidden': 'true' }, '?'),
        el('span', { className: 'mystery-wisp mystery-wisp--1', 'aria-hidden': 'true' }, '?'),
        el('span', { className: 'mystery-wisp mystery-wisp--2', 'aria-hidden': 'true' }, '?')
      )
    );
  } else if (awardId === 'open_book') {
    stage.append(
      el(
        'div',
        { className: 'popup-book-scene' },
        el(
          'div',
          { className: 'popup-avatar-wrap' },
          el(
            'div',
            { className: 'award-avatar-frame award-avatar-frame--book' },
            createAvatarSvg(av.id, 'award-avatar-svg')
          ),
          el('span', { className: 'book-orbit book-orbit--1', 'aria-hidden': 'true' }, '✓'),
          el('span', { className: 'book-orbit book-orbit--2', 'aria-hidden': 'true' }, '✦'),
          el('span', { className: 'book-orbit book-orbit--3', 'aria-hidden': 'true' }, '✓')
        ),
        el(
          'div',
          { className: 'comic-book', 'aria-hidden': 'true' },
          el('div', { className: 'comic-book__page comic-book__page--left' }),
          el('div', { className: 'comic-book__page comic-book__page--right' }),
          el('div', { className: 'comic-book__spine' }),
          el('div', { className: 'comic-book__cover' }, el('span', { className: 'comic-book__emblem' }, '📖'))
        )
      )
    );
  } else if (awardId === 'usual_suspect') {
    const count = award.count ?? 7;
    stage.append(
      el('div', { className: 'suspect-teaser' }, '📷'),
      el(
        'div',
        { className: 'mugshot-polaroid' },
        el(
          'div',
          { className: 'mugshot-subject' },
          el(
            'div',
            { className: 'award-avatar-frame award-avatar-frame--suspect' },
            createAvatarSvg(av.id, 'award-avatar-svg')
          ),
          createSweatDropSvg('mugshot-sweat')
        ),
        el(
          'div',
          { className: 'mugshot-placard' },
          el('span', { className: 'mugshot-placard__text' }, t('awards.usual_suspect.placard', { count }))
        )
      )
    );
  } else if (awardId === 'mind_reader') {
    stage.append(
      el('div', { className: 'psychic-teaser' }, '🧠'),
      el(
        'div',
        { className: 'psychic-levitator' },
        el('div', { className: 'psychic-aura', 'aria-hidden': 'true' }),
        el('div', { className: 'psychic-pulse psychic-pulse--1', 'aria-hidden': 'true' }),
        el('div', { className: 'psychic-pulse psychic-pulse--2', 'aria-hidden': 'true' }),
        el(
          'div',
          { className: 'award-avatar-frame award-avatar-frame--psychic' },
          createAvatarSvg(av.id, 'award-avatar-svg')
        ),
        el('span', { className: 'psychic-orb psychic-orb--1', 'aria-hidden': 'true' }, '✦'),
        el('span', { className: 'psychic-orb psychic-orb--2', 'aria-hidden': 'true' }, '✦'),
        el('span', { className: 'psychic-orb psychic-orb--3', 'aria-hidden': 'true' }, '✦')
      )
    );
  } else if (awardId === 'biggest_fan') {
    const targetAv = getAvatar(target?.avatar);
    stage.append(
      el('div', { className: 'fan-teaser' }, '💞'),
      el(
        'div',
        { className: 'fanclub-duo' },
        el(
          'div',
          { className: 'fanclub-fan' },
          el(
            'div',
            { className: 'award-avatar-frame award-avatar-frame--fan' },
            createAvatarSvg(av.id, 'award-avatar-svg')
          )
        ),
        el(
          'div',
          { className: 'fanclub-heart-stream', 'aria-hidden': 'true' },
          el('span', { className: 'stream-heart stream-heart--1' }, '💖'),
          el('span', { className: 'stream-heart stream-heart--2' }, '💕'),
          el('span', { className: 'stream-heart stream-heart--3' }, '💖'),
          el('span', { className: 'stream-heart stream-heart--4' }, '💗')
        ),
        el(
          'div',
          { className: 'fanclub-vip', style: { '--vip-color': targetAv.color } },
          el('span', { className: 'fanclub-vip__crown', 'aria-hidden': 'true' }, `★ ${t('awards.biggest_fan.vip')}`),
          el(
            'div',
            { className: 'award-avatar-frame award-avatar-frame--vip' },
            createAvatarSvg(targetAv.id, 'award-avatar-svg')
          ),
          el('span', { className: 'fanclub-vip__name' }, target?.name || t('player.unknown'))
        )
      )
    );
  }

  return stage;
}

function formatAwardStat(award, targetPlayer) {
  if (award.id === 'speed_demon') {
    return t('awards.speed_demon.stat', { avgSec: award.avgSec });
  }
  if (award.id === 'master_of_mystery') {
    return t('awards.master_of_mystery.stat', {
      pct: award.pct,
      fooled: award.fooled,
      total: award.total
    });
  }
  if (award.id === 'open_book') {
    return t('awards.open_book.stat', {
      pct: award.pct,
      spotted: award.spotted,
      total: award.total
    });
  }
  if (award.id === 'usual_suspect') {
    return t('awards.usual_suspect.stat', { count: award.count });
  }
  if (award.id === 'mind_reader') {
    return t('awards.mind_reader.stat', {
      pct: award.pct,
      correct: award.correct,
      total: award.total
    });
  }
  if (award.id === 'biggest_fan') {
    return t('awards.biggest_fan.stat', {
      target: targetPlayer?.name || t('player.unknown'),
      hits: award.hits,
      total: award.total
    });
  }
  return '';
}

function clearBodyAwardTheme() {
  const existing = document.getElementById('award-backdrop-host');
  if (existing) existing.remove();
  document.body.classList.remove('is-award-takeover');
  for (const id of AWARD_IDS) {
    document.body.classList.remove(`award-theme--${id}`);
  }
}

function applyBodyAwardTheme(awardId) {
  clearBodyAwardTheme();
  document.body.classList.add('is-award-takeover', `award-theme--${awardId}`);
  const backdrop = createAwardBackdrop(awardId);
  backdrop.id = 'award-backdrop-host';
  const bgStage = document.querySelector('.bg-stage');
  if (bgStage && bgStage.parentNode) {
    bgStage.insertAdjacentElement('afterend', backdrop);
  } else {
    document.body.prepend(backdrop);
  }
  return backdrop;
}

function renderAwardSlide({
  mountNode,
  award,
  winner,
  target,
  onRevealed
}) {
  clearNode(mountNode);
  const awardId = award.id;
  const meta = AWARD_META[awardId] || { emoji: '🏆' };
  const backdrop = applyBodyAwardTheme(awardId);

  const stage = createAvatarShowcase(award, winner, target);
  const drumrollEl = el('p', { className: 'award-drumroll' }, t('awards.drumroll'));
  const winnerCard = el(
    'div',
    { className: 'award-winner-card' },
    el('h2', { className: 'award-winner-name' }, winner?.name || t('player.unknown')),
    el('p', { className: 'award-stat-line' }, formatAwardStat(award, target))
  );

  const slide = el(
    'div',
    { className: `award-slide award-slide--${awardId}` },
    el(
      'div',
      { className: 'award-header-block' },
      el('span', { className: 'award-emoji-badge', 'aria-hidden': 'true' }, meta.emoji),
      el('h1', { className: 'award-title' }, t(`awards.${awardId}.title`)),
      el('p', { className: 'award-tagline' }, t(`awards.${awardId}.tagline`))
    ),
    drumrollEl,
    stage,
    winnerCard
  );

  mountNode.appendChild(slide);

  playDrumroll();
  const revealTimer = window.setTimeout(() => {
    slide.classList.add('is-revealed');
    backdrop.classList.add('is-revealed');
    playAwardReveal(awardId);
    if (typeof onRevealed === 'function') onRevealed();
  }, AWARD_REVEAL_DELAY_MS);

  return () => {
    clearTimeout(revealTimer);
  };
}

/**
 * Live game Honorable Mentions view (phase === 'awards').
 */
export function mountAwardsView(container) {
  clearNode(container);

  let destroyed = false;
  let lastRenderedIndex = -1;
  let cancelSlideTimer = null;
  let advancing = false;

  const phasePill = el('span', { className: 'phase-pill award-phase-pill' });
  const headerNextMount = el('div', { className: 'phase-header__action' });
  const stageMount = el('div', { className: 'award-stage-mount' });

  const root = el(
    'section',
    { className: 'view-enter stack stack--md awards-view' },
    el('div', { className: 'phase-header phase-header--row' }, phasePill, headerNextMount),
    stageMount
  );

  container.appendChild(root);

  function renderHostControls(currentIdx, totalAwards) {
    clearNode(headerNextMount);
    if (!isHost() || !state.room) return;

    const isLast = currentIdx >= totalAwards - 1;
    const nextDescription = isLast ? t('awards.toPodium') : t('awards.nextAward');

    const nextBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn--yellow btn--sm reveal-next-btn',
        'aria-label': nextDescription,
        title: nextDescription,
        disabled: advancing,
        onClick: async () => {
          if (advancing) return;
          advancing = true;
          nextBtn.disabled = true;
          playPop();
          try {
            await advanceAwardStep();
          } catch (err) {
            showToast(err?.message || t('guessing.advanceErr'), 'error');
            nextBtn.disabled = false;
          } finally {
            advancing = false;
          }
        }
      },
      t('reveal.nextBtn')
    );

    headerNextMount.appendChild(nextBtn);
  }

  function render() {
    if (destroyed || !state.room) return;
    const awards = Array.isArray(state.room.awards) ? state.room.awards : [];
    const idx = Math.max(0, Math.min(awards.length - 1, state.room.awardIndex || 0));

    if (awards.length === 0) {
      if (isHost()) advanceAwardStep().catch(() => {});
      return;
    }

    phasePill.textContent = t('awards.pill', { current: idx + 1, total: awards.length });
    renderHostControls(idx, awards.length);

    if (idx === lastRenderedIndex) return;
    lastRenderedIndex = idx;

    if (cancelSlideTimer) {
      cancelSlideTimer();
      cancelSlideTimer = null;
    }

    const award = awards[idx];
    const winner = state.playersByUid.get(award.uid) || { name: t('player.unknown'), avatar: 0 };
    const target = award.targetUid
      ? state.playersByUid.get(award.targetUid) || { name: t('player.unknown'), avatar: 1 }
      : null;

    cancelSlideTimer = renderAwardSlide({
      mountNode: stageMount,
      award,
      winner,
      target
    });
  }

  render();

  return {
    update: render,
    destroy() {
      destroyed = true;
      if (cancelSlideTimer) {
        cancelSlideTimer();
        cancelSlideTimer = null;
      }
      clearBodyAwardTheme();
    }
  };
}

function pickRandomAvatarId(excludeId = null) {
  const pool = AVATARS.map((a) => a.id).filter((id) => id !== excludeId);
  return pool[Math.floor(Math.random() * pool.length)];
}

function pickRandomSampleNames() {
  const idxA = Math.floor(Math.random() * PREVIEW_SAMPLE_NAMES.length);
  let idxB = Math.floor(Math.random() * (PREVIEW_SAMPLE_NAMES.length - 1));
  if (idxB >= idxA) idxB += 1;
  return [PREVIEW_SAMPLE_NAMES[idxA], PREVIEW_SAMPLE_NAMES[idxB]];
}

function buildPreviewAward(awardId) {
  if (awardId === 'speed_demon') return { id: awardId, uid: 'preview-a', avgSec: 12.4 };
  if (awardId === 'master_of_mystery') return { id: awardId, uid: 'preview-a', pct: 85, fooled: 17, total: 20 };
  if (awardId === 'open_book') return { id: awardId, uid: 'preview-a', pct: 90, spotted: 18, total: 20 };
  if (awardId === 'usual_suspect') return { id: awardId, uid: 'preview-a', count: 9 };
  if (awardId === 'mind_reader') return { id: awardId, uid: 'preview-a', pct: 88, correct: 14, total: 16 };
  return { id: 'biggest_fan', uid: 'preview-a', targetUid: 'preview-b', hits: 5, total: 5 };
}

/**
 * Hidden standalone animation preview route (#/animations/1 .. #/animations/6).
 * Picks a fresh random avatar on every load so every character can be tested easily.
 */
export function mountAwardPreviewView(container, { index, onSelectIndex }) {
  clearNode(container);

  const safeIndex = Math.max(0, Math.min(AWARD_IDS.length - 1, index));
  const awardId = AWARD_IDS[safeIndex];
  const award = buildPreviewAward(awardId);

  const winnerAvatar = pickRandomAvatarId();
  const targetAvatar = pickRandomAvatarId(winnerAvatar);
  const [winnerName, targetName] = pickRandomSampleNames();
  const winner = { uid: 'preview-a', name: winnerName, avatar: winnerAvatar };
  const target = { uid: 'preview-b', name: targetName, avatar: targetAvatar };

  let cancelSlideTimer = null;

  const phasePill = el(
    'span',
    { className: 'phase-pill award-phase-pill' },
    t('awards.previewPill', { current: safeIndex + 1, total: AWARD_IDS.length })
  );

  const replayBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn--ghost btn--sm reveal-next-btn',
      onClick: () => {
        playPop();
        runSlide();
      }
    },
    t('awards.replayBtn')
  );

  const nextBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn--yellow btn--sm reveal-next-btn',
      'aria-label': t('awards.nextPreview'),
      title: t('awards.nextPreview'),
      onClick: () => {
        playPop();
        const nextIdx = (safeIndex + 1) % AWARD_IDS.length;
        if (typeof onSelectIndex === 'function') onSelectIndex(nextIdx);
      }
    },
    t('reveal.nextBtn')
  );

  const stageMount = el('div', { className: 'award-stage-mount' });

  const root = el(
    'section',
    { className: 'view-enter stack stack--md awards-view awards-view--preview' },
    el(
      'div',
      { className: 'phase-header phase-header--row' },
      phasePill,
      el('div', { className: 'phase-header__action award-preview-actions' }, replayBtn, nextBtn)
    ),
    stageMount
  );

  container.appendChild(root);

  function runSlide() {
    if (cancelSlideTimer) {
      cancelSlideTimer();
      cancelSlideTimer = null;
    }
    cancelSlideTimer = renderAwardSlide({
      mountNode: stageMount,
      award,
      winner,
      target
    });
  }

  runSlide();

  return {
    update() {},
    destroy() {
      if (cancelSlideTimer) {
        cancelSlideTimer();
        cancelSlideTimer = null;
      }
      clearBodyAwardTheme();
    }
  };
}
