import { getAvatar } from '../constants.js';
import { launchConfetti, stopConfetti } from '../confetti.js';
import { playAgainAsHost } from '../host.js';
import { t } from '../i18n.js';
import { playFanfare, playPop } from '../sound.js';
import { isHost, leaveRoom, state } from '../state.js';
import {
  clearNode,
  createAvatarBadge,
  createPlayerTag,
  el,
  rankPlayersByScore,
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

    const ranked = rankPlayersByScore(state.players, room.scores);
    const topEntry = ranked[0];
    const tiedWinners = topEntry ? ranked.filter((entry) => entry.rank === 1) : [];
    const headline =
      tiedWinners.length > 1
        ? t('final.tie', { names: tiedWinners.map((e) => e.player.name).join(' & ') })
        : topEntry
          ? t('final.wins', { name: topEntry.player.name })
          : t('final.gameOver');

    const medalForRank = (rank) => (rank === 1 ? '👑' : rank === 2 ? '🥈' : '🥉');
    const heightClassForRank = (rank) => `podium__col--${Math.min(3, Math.max(1, rank))}`;

    // Podium visual order: 2nd slot | 1st slot | 3rd slot.
    // Tied players share the same rank number, medal, avatar size, and stand height.
    const podiumOrder = [ranked[1], ranked[0], ranked[2]].filter(Boolean);

    const podiumEl = el('div', { className: 'podium', 'aria-label': t('final.podiumAria') });
    for (const entry of podiumOrder) {
      const av = getAvatar(entry.player.avatar);
      podiumEl.appendChild(
        el(
          'div',
          {
            className: `podium__col ${heightClassForRank(entry.rank)}`,
            style: { '--podium-color': av.color }
          },
          el('div', { className: 'podium__medal', 'aria-hidden': 'true' }, medalForRank(entry.rank)),
          createAvatarBadge(entry.player.avatar, entry.rank === 1 ? 'lg' : 'md'),
          el('div', { className: 'podium__name' }, entry.player.name),
          el(
            'div',
            { className: 'podium__block' },
            el('span', { className: 'podium__place' }, `#${entry.rank}`),
            el('span', { className: 'podium__pts' }, t('final.pts', { n: entry.score }))
          )
        )
      );
    }

    const fullBoard = el('ol', { className: 'scoreboard-list' });
    for (const { player: p, score: pts, rank } of ranked) {
      fullBoard.appendChild(
        el(
          'li',
          { className: `scoreboard-row ${rank === 1 ? 'is-leader' : ''}` },
          el('span', { className: 'scoreboard-row__rank' }, `#${rank}`),
          createPlayerTag(p, { isMe: p.uid === state.uid, isHost: p.uid === room.host, size: 'md' }),
          el('span', { className: 'score-value' }, `${pts}`)
        )
      );
    }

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

    const backHomeBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn--ghost btn--sm',
        onClick: async () => {
          if (backHomeBtn.disabled) return;
          backHomeBtn.disabled = true;
          playPop();
          await leaveRoom();
        }
      },
      t('final.backHome')
    );
    actionsEl.appendChild(backHomeBtn);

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
