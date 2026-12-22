import { getAvatar } from '../constants.js';
import { launchConfetti, stopConfetti } from '../confetti.js';
import { playAgainAsHost } from '../host.js';
import { t } from '../i18n.js';
import { playFanfare, playPop } from '../sound.js';
import { isHost, leaveRoomLocal, state } from '../state.js';
import {
  clearNode,
  createAvatarBadge,
  createPlayerTag,
  el,
  showToast
} from '../ui.js';

export function mountFinalView(container, { onRoomError }) {
  clearNode(container);

  let creatingNext = false;

  const root = el('section', { className: 'view-enter stack stack--lg final-view' });
  container.appendChild(root);

  playFanfare();
  launchConfetti(4800);

  function render() {
    clearNode(root);
    const room = state.room;
    if (!room) return;

    const sorted = [...state.players].sort((a, b) => {
      const sa = room.scores?.[a.uid] ?? 0;
      const sb = room.scores?.[b.uid] ?? 0;
      return sb - sa || a.name.localeCompare(b.name);
    });

    const winner = sorted[0];
    const topScore = winner ? (room.scores?.[winner.uid] ?? 0) : 0;
    const tiedWinners = sorted.filter((p) => (room.scores?.[p.uid] ?? 0) === topScore);
    const headline =
      tiedWinners.length > 1
        ? t('final.tie', { names: tiedWinners.map((p) => p.name).join(' & ') })
        : winner
          ? t('final.wins', { name: winner.name })
          : t('final.gameOver');

    // Podium visual order: 2nd | 1st | 3rd
    const podiumOrder = [
      { place: 2, player: sorted[1], medal: '🥈', heightClass: 'podium__col--2' },
      { place: 1, player: sorted[0], medal: '👑', heightClass: 'podium__col--1' },
      { place: 3, player: sorted[2], medal: '🥉', heightClass: 'podium__col--3' }
    ].filter((slot) => Boolean(slot.player));

    const podiumEl = el('div', { className: 'podium', 'aria-label': t('final.podiumAria') });
    for (const slot of podiumOrder) {
      const av = getAvatar(slot.player.avatar);
      const pts = room.scores?.[slot.player.uid] ?? 0;
      podiumEl.appendChild(
        el(
          'div',
          {
            className: `podium__col ${slot.heightClass}`,
            style: { '--podium-color': av.color }
          },
          el('div', { className: 'podium__medal', 'aria-hidden': 'true' }, slot.medal),
          createAvatarBadge(slot.player.avatar, slot.place === 1 ? 'lg' : 'md'),
          el('div', { className: 'podium__name' }, slot.player.name),
          el(
            'div',
            { className: 'podium__block' },
            el('span', { className: 'podium__place' }, `#${slot.place}`),
            el('span', { className: 'podium__pts' }, t('final.pts', { n: pts }))
          )
        )
      );
    }

    const fullBoard = el('ol', { className: 'scoreboard-list' });
    sorted.forEach((p, idx) => {
      const pts = room.scores?.[p.uid] ?? 0;
      fullBoard.appendChild(
        el(
          'li',
          { className: `scoreboard-row ${idx === 0 ? 'is-leader' : ''}` },
          el('span', { className: 'scoreboard-row__rank' }, `#${idx + 1}`),
          createPlayerTag(p, { isMe: p.uid === state.uid, isHost: p.uid === room.host, size: 'md' }),
          el('span', { className: 'score-value' }, `${pts}`)
        )
      );
    });

    const actionsEl = el('div', { className: 'panel stack stack--sm panel--center' });
    if (isHost()) {
      const playAgainBtn = el(
        'button',
        {
          type: 'button',
          className: 'btn btn--lg btn--lime btn--full',
          disabled: creatingNext,
          onClick: async () => {
            if (creatingNext) return;
            creatingNext = true;
            playAgainBtn.disabled = true;
            playAgainBtn.textContent = t('final.creatingNext');
            playPop();
            try {
              await playAgainAsHost(onRoomError);
            } catch (err) {
              creatingNext = false;
              showToast(err?.message || t('final.createNextErr'), 'error');
              render();
            }
          }
        },
        creatingNext ? t('final.creatingNext') : t('final.playAgain')
      );
      actionsEl.appendChild(playAgainBtn);
    } else {
      actionsEl.appendChild(
        el(
          'p',
          { className: 'waiting-banner' },
          room.nextRoom
            ? t('final.joiningNext', { code: room.nextRoom })
            : t('final.waitingNext')
        )
      );
    }

    actionsEl.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn--ghost btn--sm',
          onClick: () => {
            playPop();
            leaveRoomLocal();
          }
        },
        t('final.backHome')
      )
    );

    root.appendChild(
      el(
        'div',
        { className: 'hero-title' },
        el('div', { className: 'hero-eyebrow' }, t('final.eyebrow')),
        el('h1', { className: 'display-title display-title--sm' }, headline)
      )
    );
    root.appendChild(podiumEl);
    root.appendChild(
      el(
        'div',
        { className: 'panel stack stack--sm' },
        el('h2', { className: 'section-title' }, t('final.fullStandings')),
        fullBoard
      )
    );
    root.appendChild(actionsEl);
  }

  render();

  return {
    update: render,
    destroy() {
      stopConfetti();
    }
  };
}
