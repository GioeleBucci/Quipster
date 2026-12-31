import {
  getAvatar,
  getBasePointsForRound,
  isFinalRound,
  REVEAL_FLIP_DELAY_MS
} from '../constants.js';
import {
  fetchRoundAnswers,
  fetchRoundAuthors,
  fetchRoundGuesses
} from '../firebase.js';
import { advanceRevealStep, endGameEarly } from '../host.js';
import { t } from '../i18n.js';
import { createArrowRightIcon } from '../icons.js';
import { setMusicCategory } from '../music.js';
import { computeRevealState } from '../scoring.js';
import {
  playAllWinners,
  playCardMiss,
  playCardWin,
  playFlip,
  playPoint,
  playPop,
  playRankDown,
  playRankUp,
  playRevealDrumroll,
  playSpeedBonus,
  playZeroWinners
} from '../sound.js';
import { isHost, state } from '../state.js';
import {
  clearNode,
  createAvatarBadge,
  createFinalMultiplierPill,
  createPlayerTag,
  createPromptAuthorBadge,
  el,
  rankPlayersByScore,
  setPromptText,
  showConfirmModal,
  showToast
} from '../ui.js';

export function mountRevealView(container) {
  clearNode(container);

  const round = state.room.round;
  const finalRound = isFinalRound(round, state.room.totalRounds);
  let destroyed = false;
  let lastRenderedIndex = -1;
  let flipTimer = null;
  let scoreTimer = null;
  let speedSoundTimer = null;
  let reorderTimer = null;
  let reorderCleanupTimer = null;
  let secondarySlideTimer = null;
  let cancelDrumroll = null;
  let advancing = false;

  const phasePill = el('span', { className: 'phase-pill' }, t('reveal.pill', { round }));
  const pillsGroup = el(
    'div',
    { className: 'phase-pills-group' },
    phasePill,
    finalRound ? createFinalMultiplierPill() : null
  );
  const headerNextMount = el('div', { className: 'phase-header__action' });
  const stageMount = el('div', { className: 'stack stack--md' });
  const hostControlsMount = el('div', { className: 'host-controls' });

  const root = el(
    'section',
    { className: 'view-enter stack stack--md' },
    el('div', { className: 'phase-header phase-header--row' }, pillsGroup, headerNextMount),
    stageMount,
    hostControlsMount
  );

  container.appendChild(root);

  function clearStepTimers() {
    if (flipTimer !== null) {
      clearTimeout(flipTimer);
      flipTimer = null;
    }
    if (scoreTimer !== null) {
      clearTimeout(scoreTimer);
      scoreTimer = null;
    }
    if (speedSoundTimer !== null) {
      clearTimeout(speedSoundTimer);
      speedSoundTimer = null;
    }
    if (reorderTimer !== null) {
      clearTimeout(reorderTimer);
      reorderTimer = null;
    }
    if (reorderCleanupTimer !== null) {
      clearTimeout(reorderCleanupTimer);
      reorderCleanupTimer = null;
    }
    if (secondarySlideTimer !== null) {
      clearTimeout(secondarySlideTimer);
      secondarySlideTimer = null;
    }
    if (cancelDrumroll) {
      cancelDrumroll();
      cancelDrumroll = null;
    }
  }

  function computeRevealScoring(revealIndex) {
    const room = state.room;
    return computeRevealState({
      authors: state.roundData.authors,
      guesses: state.roundData.guesses,
      order: room.order || [],
      players: state.players,
      roomScores: room.scores || {},
      revealIndex,
      basePointsPerMatch: getBasePointsForRound(room.round, room.totalRounds)
    });
  }

  function renderHostControls(isScoreboardStep) {
    clearNode(headerNextMount);
    clearNode(hostControlsMount);
    if (!isHost() || !state.room) return;

    const room = state.room;
    const totalCards = (room.order || []).length;
    const isLastRound = room.round >= room.totalRounds;
    const isLastCard = room.revealIndex >= totalCards - 1;

    let nextDescription = t('reveal.nextAnswer');
    if (isScoreboardStep) {
      nextDescription = isLastRound
        ? t('reveal.honorableMentions')
        : t('reveal.startNextRound', { round: room.round + 1 });
    } else if (isLastCard) {
      nextDescription = isLastRound ? t('reveal.honorableMentions') : t('reveal.roundScoreboard');
    }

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
            await advanceRevealStep();
          } catch (err) {
            showToast(err?.message || t('guessing.advanceErr'), 'error');
            nextBtn.disabled = false;
          } finally {
            advancing = false;
          }
        }
      },
      el('span', {}, t('reveal.nextBtn')),
      createArrowRightIcon('reveal-next-btn__arrow')
    );

    headerNextMount.appendChild(nextBtn);

    const endBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn--ghost btn--sm',
        onClick: async () => {
          const ok = await showConfirmModal({
            title: t('host.endModalTitle'),
            body: t('host.endModalBody'),
            confirmLabel: t('host.endGame')
          });
          if (ok) {
            playPop();
            endGameEarly().catch((err) => showToast(err?.message || t('host.endErr'), 'error'));
          }
        }
      },
      t('host.endGame')
    );

    hostControlsMount.appendChild(
      el(
        'div',
        { className: 'host-bar' },
        el('span', { className: 'host-bar__label' }, t('host.shortLabel')),
        el('div', { className: 'host-bar__actions' }, endBtn)
      )
    );
  }

  function renderScoreboardStep(scoring, noAnswersThisRound) {
    clearStepTimers();
    setMusicCategory('partial');
    const room = state.room;
    phasePill.textContent = t('reveal.scoreboardPill', { round: room.round, total: room.totalRounds });

    clearNode(stageMount);

    if (noAnswersThisRound) {
      stageMount.appendChild(
        el(
          'div',
          { className: 'panel panel--center pop-in' },
          el('div', { className: 'waiting-card__emoji', 'aria-hidden': 'true' }, '🦗'),
          el('h2', { className: 'section-title' }, t('reveal.noAnswersTitle')),
          el('p', { className: 'muted-note' }, t('reveal.noAnswersDesc'))
        )
      );
    }

    const nextRanked = rankPlayersByScore(state.players, room.scores);
    const prevScores = {};
    for (const p of state.players) {
      const earned = scoring.roundEarned.get(p.uid) || 0;
      prevScores[p.uid] = Math.max(0, (room.scores?.[p.uid] ?? 0) - earned);
    }
    const prevRanked = rankPlayersByScore(state.players, prevScores);
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hasPositionChange =
      room.round > 1 &&
      !reducedMotion &&
      nextRanked.some((entry, idx) => prevRanked[idx]?.player.uid !== entry.player.uid);

    const initialList = hasPositionChange ? prevRanked : nextRanked;
    const rowRefsByUid = new Map();
    const board = el('ol', { className: 'scoreboard-list' });

    for (const { player: p, score, rank } of initialList) {
      const delta = scoring.roundEarned.get(p.uid) || 0;
      const speedBonus = scoring.speedBonusByUid.get(p.uid) || 0;
      const base = scoring.baseByUid.get(p.uid) ?? Math.max(0, delta - speedBonus);
      const deltaPill =
        delta > 0
          ? speedBonus > 0
            ? el(
                'span',
                {
                  className: 'delta-pill delta-pill--speed',
                  title: t('reveal.speedBonusTitle', { base, speed: speedBonus })
                },
                el('span', {}, `+${base}`),
                el(
                  'span',
                  { className: 'delta-pill__speed' },
                  el('span', { className: 'delta-pill__bolt', 'aria-hidden': 'true' }, '⚡'),
                  `+${speedBonus}`
                )
              )
            : el('span', { className: 'delta-pill' }, `+${delta}`)
          : null;

      const rankEl = el('span', { className: 'scoreboard-row__rank' }, `#${rank}`);
      const scoreEl = el('span', { className: 'score-value' }, `${score}`);
      const row = el(
        'li',
        { className: `scoreboard-row ${rank === 1 ? 'is-leader' : ''} pop-in` },
        rankEl,
        createPlayerTag(p, { isMe: p.uid === state.uid, isHost: p.uid === room.host, size: 'md' }),
        el('div', { className: 'scoreboard-row__scores' }, deltaPill, scoreEl)
      );
      rowRefsByUid.set(p.uid, { row, rankEl, scoreEl });
      board.appendChild(row);
    }

    const nextRound = room.round + 1;
    const nextBanner = isFinalRound(nextRound, room.totalRounds)
      ? el('div', { className: 'scoreboard-next-banner pop-in' }, t('reveal.nextUpFinalDouble'))
      : null;

    stageMount.appendChild(
      el(
        'div',
        { className: 'panel stack stack--sm' },
        el('h2', { className: 'section-title' }, t('reveal.standingsAfter', { round: room.round })),
        board
      )
    );
    if (nextBanner) stageMount.appendChild(nextBanner);

    renderHostControls(true);

    const anySpeedBonus = Array.from(scoring.speedBonusByUid.values()).some((v) => v > 0);
    if (anySpeedBonus) {
      speedSoundTimer = window.setTimeout(() => {
        speedSoundTimer = null;
        if (!destroyed) playSpeedBonus();
      }, 240);
    }

    if (hasPositionChange) {
      const prevIndexByUid = new Map(prevRanked.map((entry, idx) => [entry.player.uid, idx]));

      reorderTimer = window.setTimeout(() => {
        reorderTimer = null;
        if (destroyed) return;

        // FLIP: 1) Measure initial vertical positions before reordering.
        const firstTops = new Map();
        for (const [uid, refs] of rowRefsByUid.entries()) {
          refs.row.classList.remove('pop-in');
          firstTops.set(uid, refs.row.getBoundingClientRect().top);
        }

        // 2) Update ranks/scores and reorder rows in the DOM to new standings.
        const moved = [];
        let myDirection = 0; // -1 = climbed, +1 = dropped, 0 = unchanged
        let anyClimbed = false;
        let anyDropped = false;

        nextRanked.forEach(({ player: p, score, rank }) => {
          const refs = rowRefsByUid.get(p.uid);
          if (!refs) return;
          refs.rankEl.textContent = `#${rank}`;
          refs.scoreEl.textContent = `${score}`;
          refs.row.classList.toggle('is-leader', rank === 1);
          board.appendChild(refs.row);
        });

        // 3) Measure final positions and invert with translateY.
        nextRanked.forEach(({ player: p }, nextIdx) => {
          const refs = rowRefsByUid.get(p.uid);
          if (!refs) return;
          const prevTop = firstTops.get(p.uid);
          const nextTop = refs.row.getBoundingClientRect().top;
          const dy = prevTop - nextTop;
          if (Math.abs(dy) < 1) return;

          const prevIdx = prevIndexByUid.get(p.uid) ?? nextIdx;
          const climbed = nextIdx < prevIdx;
          if (climbed) anyClimbed = true;
          else anyDropped = true;
          if (p.uid === state.uid) {
            myDirection = climbed ? -1 : 1;
          }

          const directionClass = climbed ? 'is-climbing' : 'is-dropping';
          refs.row.classList.add(directionClass);
          refs.row.style.transition = 'none';
          refs.row.style.transform = `translateY(${dy}px)`;
          moved.push({ row: refs.row, directionClass });
        });

        if (moved.length === 0) return;

        // Force layout so inverted transforms commit before starting transition.
        board.getBoundingClientRect();

        // 4) Play smooth slide into final positions + rank slide SFX.
        for (const { row } of moved) {
          row.style.transition = 'transform 0.68s cubic-bezier(0.22, 1, 0.36, 1)';
          row.style.transform = 'translateY(0)';
        }

        if (myDirection < 0) {
          playRankUp();
        } else if (myDirection > 0) {
          playRankDown();
        } else if (anyClimbed && anyDropped) {
          playRankUp();
          secondarySlideTimer = window.setTimeout(() => {
            secondarySlideTimer = null;
            if (!destroyed) playRankDown();
          }, 190);
        } else if (anyClimbed) {
          playRankUp();
        } else if (anyDropped) {
          playRankDown();
        }

        reorderCleanupTimer = window.setTimeout(() => {
          reorderCleanupTimer = null;
          if (destroyed) return;
          for (const { row, directionClass } of moved) {
            row.style.transition = '';
            row.style.transform = '';
            row.classList.remove(directionClass);
          }
        }, 740);
      }, 520);
    }
  }

  function renderCardStep(revealIndex, scoring) {
    setMusicCategory(null);
    const room = state.room;
    const basePts = getBasePointsForRound(room.round, room.totalRounds);
    const order = room.order || [];
    const ansId = order[revealIndex];
    const answer = state.roundData.answersById.get(ansId);
    const authorUid = state.roundData.authorsByAnswerId.get(ansId);
    const author = authorUid ? state.playersByUid.get(authorUid) : null;
    const authorAvatar = getAvatar(author?.avatar);

    phasePill.textContent = t('reveal.cardPill', { current: revealIndex + 1, total: order.length });
    clearNode(stageMount);

    const flipCard = el(
      'div',
      {
        className: 'flip-card is-building',
        style: { '--flip-delay': `${REVEAL_FLIP_DELAY_MS}ms` }
      },
      el(
        'div',
        { className: 'flip-card__inner' },
        el(
          'div',
          { className: 'flip-card__face flip-card__front' },
          el('span', { className: 'eyebrow' }, t('reveal.whoWrote')),
          el('p', { className: 'reveal-answer-text' }, answer ? `“${answer.text}”` : '…'),
          el(
            'div',
            { className: 'flip-buildup' },
            el('span', { className: 'flip-hint' }, t('reveal.drumroll')),
            el(
              'div',
              { className: 'flip-buildup__track', 'aria-hidden': 'true' },
              el('div', { className: 'flip-buildup__fill' })
            )
          )
        ),
        el(
          'div',
          {
            className: 'flip-card__face flip-card__back',
            style: { '--author-color': authorAvatar.color }
          },
          el('span', { className: 'eyebrow' }, t('reveal.writtenBy')),
          el(
            'div',
            { className: 'reveal-author' },
            createAvatarBadge(author?.avatar, 'lg'),
            el('h2', { className: 'reveal-author__name' }, author?.name || t('reveal.mysteryPlayer'))
          ),
          el('p', { className: 'reveal-quote' }, answer ? `“${answer.text}”` : '')
        )
      )
    );

    const winnersSet = scoring.perCardWinners.get(ansId) || new Set();
    const guessRows = [];

    for (const p of state.players) {
      if (p.uid === authorUid) continue;
      const gMap = state.roundData.guessesByUid.get(p.uid);
      const guessedUid = gMap ? gMap[ansId] : null;
      const guessedPlayer = guessedUid ? state.playersByUid.get(guessedUid) : null;
      const isRight = winnersSet.has(p.uid);

      guessRows.push(
        el(
          'li',
          { className: `guess-result ${isRight ? 'is-correct' : 'is-wrong'}` },
          el(
            'div',
            { className: 'guess-result__who' },
            createAvatarBadge(p.avatar, 'sm'),
            el('span', { className: 'guess-result__name' }, p.name)
          ),
          isRight
            ? el('span', { className: 'result-badge result-badge--correct' }, t('reveal.correctPts', { pts: basePts }))
            : el(
                'span',
                { className: 'result-badge result-badge--wrong' },
                guessedPlayer
                  ? t('reveal.guessedWrong', { name: guessedPlayer.name })
                  : t('reveal.noGuess')
              )
        )
      );
    }

    const breakdownPanel = el(
      'div',
      { className: 'panel stack stack--sm reveal-breakdown is-hidden-until-flip' },
      el('h3', { className: 'section-title' }, t('reveal.whoNailed')),
      guessRows.length > 0
        ? el('ul', { className: 'guess-result-list' }, ...guessRows)
        : el('p', { className: 'muted-note' }, t('reveal.noGuesses'))
    );

    const promptAuthorBadge = createPromptAuthorBadge(room.promptAuthor, state.playersByUid);
    stageMount.appendChild(
      el(
        'div',
        { className: 'prompt-mini' },
        el('span', { className: 'prompt-mini__label' }, t('guessing.promptPrefix')),
        setPromptText(el('span'), room.prompt || ''),
        promptAuthorBadge
      )
    );
    stageMount.appendChild(flipCard);
    stageMount.appendChild(breakdownPanel);

    renderHostControls(false);

    const eligibleGuessers = state.players.filter((p) => p.uid !== authorUid).length;

    clearStepTimers();
    cancelDrumroll = playRevealDrumroll(Math.max(500, REVEAL_FLIP_DELAY_MS - 100));
    flipTimer = window.setTimeout(() => {
      if (destroyed) return;
      cancelDrumroll = null;
      flipCard.classList.remove('is-building');
      flipCard.classList.add('is-flipped');
      breakdownPanel.classList.remove('is-hidden-until-flip');
      playFlip();

      scoreTimer = window.setTimeout(() => {
        if (destroyed) return;
        if (eligibleGuessers > 0 && winnersSet.size === 0) {
          playZeroWinners();
        } else if (eligibleGuessers > 0 && winnersSet.size >= eligibleGuessers) {
          playAllWinners();
        } else if (winnersSet.has(state.uid)) {
          playCardWin();
        } else if (state.uid !== authorUid) {
          playCardMiss();
        } else if (winnersSet.size > 0) {
          playPoint();
        }
      }, 420);
    }, REVEAL_FLIP_DELAY_MS);
  }

  function render() {
    if (destroyed || !state.room) return;

    if (!state.roundData.revealLoaded) {
      clearNode(stageMount);
      stageMount.appendChild(
        el(
          'div',
          { className: 'panel panel--center loading-panel' },
          el('div', { className: 'spinner', 'aria-hidden': 'true' }),
          el('p', { className: 'loading-panel__text' }, t('reveal.loading'))
        )
      );
      return;
    }

    const order = state.room.order || [];
    const idx = state.room.revealIndex || 0;
    const isScoreboardStep = order.length === 0 || idx >= order.length;

    if (idx === lastRenderedIndex) {
      renderHostControls(isScoreboardStep);
      return;
    }
    lastRenderedIndex = idx;

    const scoring = computeRevealScoring(idx);
    if (isScoreboardStep) {
      renderScoreboardStep(scoring, order.length === 0);
    } else {
      renderCardStep(idx, scoring);
    }
  }

  async function loadRevealData() {
    try {
      const promises = [
        state.roundData.answersLoaded
          ? Promise.resolve(state.roundData.answers)
          : fetchRoundAnswers(state.roomCode, round),
        fetchRoundAuthors(state.roomCode, round),
        fetchRoundGuesses(state.roomCode, round)
      ];

      const [answers, authors, guesses] = await Promise.all(promises);
      if (destroyed || state.room?.round !== round) return;

      state.roundData.answers = answers;
      state.roundData.answersById = new Map(answers.map((a) => [a.id, a]));
      state.roundData.answersLoaded = true;

      state.roundData.authors = authors;
      state.roundData.authorsByAnswerId = new Map();
      state.roundData.authorsByUid = new Map();
      for (const a of authors) {
        if (a.answerId && a.uid) {
          state.roundData.authorsByAnswerId.set(a.answerId, a.uid);
          state.roundData.authorsByUid.set(a.uid, a.answerId);
        }
      }

      state.roundData.guesses = guesses;
      state.roundData.guessesByUid = new Map();
      for (const g of guesses) {
        state.roundData.guessesByUid.set(g.uid, g.guesses || {});
      }

      state.roundData.revealLoaded = true;
      render();
    } catch (err) {
      if (!destroyed) {
        showToast(err?.message || t('reveal.loadErr'), 'error');
      }
    }
  }

  render();
  loadRevealData();

  return {
    update: render,
    destroy() {
      destroyed = true;
      clearStepTimers();
    }
  };
}
