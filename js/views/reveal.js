import { getAvatar, POINTS_PER_CORRECT_GUESS } from '../constants.js';
import {
  fetchRoundAnswers,
  fetchRoundAuthors,
  fetchRoundGuesses,
  timestampToMillis
} from '../firebase.js';
import { advanceRevealStep, endGameEarly } from '../host.js';
import { playFlip, playPoint, playPop } from '../sound.js';
import { isHost, state } from '../state.js';
import {
  clearNode,
  createAvatarBadge,
  createPlayerTag,
  createTimerBar,
  el,
  showConfirmModal,
  showToast
} from '../ui.js';

export function mountRevealView(container) {
  clearNode(container);

  const round = state.room.round;
  let destroyed = false;
  let lastRenderedIndex = -1;
  let flipTimer = null;
  let scoreTimer = null;
  let advancing = false;

  const timer = createTimerBar();
  const phasePill = el('span', { className: 'phase-pill' }, `ROUND ${round} · REVEAL`);
  const stageMount = el('div', { className: 'stack stack--md' });
  const hostControlsMount = el('div', { className: 'host-controls' });

  const root = el(
    'section',
    { className: 'view-enter stack stack--md' },
    el('div', { className: 'phase-header' }, phasePill, timer.node),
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
  }

  /**
   * For a given revealIndex k, compute:
   * - perCardAwards: Map<answerId, Set<guesserUid>> (valid +1 winners on that card)
   * - scoresBefore: Map<uid, number> (before card k flips)
   * - scoresAfter: Map<uid, number> (after card k flips)
   * - roundTotalEarned: Map<uid, number> (total earned in this round across all cards)
   *
   * Because room.scores already contains the full round's points atomically,
   * subtracting unrevealed cards avoids spoilers while staying 100% idempotent.
   */
  function computeRevealScoring(revealIndex) {
    const room = state.room;
    const order = room.order || [];
    const authorByAnswer = state.roundData.authorsByAnswerId;
    const guessesByUid = state.roundData.guessesByUid;

    const perCardWinners = new Map();
    for (const ansId of order) perCardWinners.set(ansId, new Set());

    const roundEarned = new Map();
    const unrevealedPoints = new Map();
    const currentCardPoints = new Map();

    const orderIndexMap = new Map(order.map((id, idx) => [id, idx]));

    for (const [guesserUid, guessMap] of guessesByUid.entries()) {
      const usedTargets = new Set();
      for (const [ansId, guessedUid] of Object.entries(guessMap || {})) {
        const cardIdx = orderIndexMap.get(ansId);
        if (cardIdx === undefined) continue;
        const realAuthor = authorByAnswer.get(ansId);
        if (!realAuthor || realAuthor === guesserUid || guessedUid === guesserUid) continue;
        if (usedTargets.has(guessedUid)) continue;
        usedTargets.add(guessedUid);

        if (realAuthor === guessedUid) {
          perCardWinners.get(ansId).add(guesserUid);
          roundEarned.set(guesserUid, (roundEarned.get(guesserUid) || 0) + POINTS_PER_CORRECT_GUESS);
          if (cardIdx > revealIndex) {
            unrevealedPoints.set(
              guesserUid,
              (unrevealedPoints.get(guesserUid) || 0) + POINTS_PER_CORRECT_GUESS
            );
          } else if (cardIdx === revealIndex) {
            currentCardPoints.set(
              guesserUid,
              (currentCardPoints.get(guesserUid) || 0) + POINTS_PER_CORRECT_GUESS
            );
          }
        }
      }
    }

    const scoresAfter = new Map();
    const scoresBefore = new Map();
    for (const p of state.players) {
      const total = room.scores?.[p.uid] ?? 0;
      const after = Math.max(0, total - (unrevealedPoints.get(p.uid) || 0));
      const before = Math.max(0, after - (currentCardPoints.get(p.uid) || 0));
      scoresAfter.set(p.uid, after);
      scoresBefore.set(p.uid, before);
    }

    return { perCardWinners, scoresBefore, scoresAfter, currentCardPoints, roundEarned };
  }

  function renderHostControls(isScoreboardStep) {
    clearNode(hostControlsMount);
    if (!isHost() || !state.room) return;

    const room = state.room;
    const totalCards = (room.order || []).length;
    const isLastRound = room.round >= room.totalRounds;
    const isLastCard = room.revealIndex >= totalCards - 1;

    let nextLabel = 'Next Answer →';
    if (isScoreboardStep) {
      nextLabel = isLastRound ? 'Final Podium →' : `Start Round ${room.round + 1} →`;
    } else if (isLastCard) {
      nextLabel = isLastRound ? 'Final Podium →' : 'Round Scoreboard →';
    }

    const nextBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn--yellow btn--md',
        disabled: advancing,
        onClick: async () => {
          if (advancing) return;
          advancing = true;
          nextBtn.disabled = true;
          playPop();
          try {
            await advanceRevealStep();
          } catch (err) {
            showToast(err?.message || 'Could not advance.', 'error');
          } finally {
            advancing = false;
          }
        }
      },
      nextLabel
    );

    const endBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn--ghost btn--sm',
        onClick: async () => {
          const ok = await showConfirmModal({
            title: 'End game now?',
            body: 'Everyone will jump straight to the final podium with current scores.',
            confirmLabel: 'End Game'
          });
          if (ok) {
            playPop();
            endGameEarly().catch((err) => showToast(err?.message || 'Failed to end game.', 'error'));
          }
        }
      },
      'End Game'
    );

    hostControlsMount.appendChild(
      el(
        'div',
        { className: 'host-bar' },
        el('span', { className: 'host-bar__label' }, 'HOST'),
        el('div', { className: 'host-bar__actions' }, nextBtn, endBtn)
      )
    );
  }

  function renderScoreboardStep(scoring, noAnswersThisRound) {
    const room = state.room;
    phasePill.textContent = `ROUND ${room.round} OF ${room.totalRounds} · SCOREBOARD`;

    clearNode(stageMount);

    if (noAnswersThisRound) {
      stageMount.appendChild(
        el(
          'div',
          { className: 'panel panel--center pop-in' },
          el('div', { className: 'waiting-card__emoji', 'aria-hidden': 'true' }, '🦗'),
          el('h2', { className: 'section-title' }, 'No Answers Submitted!'),
          el('p', { className: 'muted-note' }, 'Nobody beat the clock this round. Moving on!')
        )
      );
    }

    const sorted = [...state.players].sort((a, b) => {
      const sa = room.scores?.[a.uid] ?? 0;
      const sb = room.scores?.[b.uid] ?? 0;
      return sb - sa || a.name.localeCompare(b.name);
    });

    const board = el('ol', { className: 'scoreboard-list' });
    sorted.forEach((p, idx) => {
      const score = room.scores?.[p.uid] ?? 0;
      const delta = scoring.roundEarned.get(p.uid) || 0;
      const row = el(
        'li',
        { className: `scoreboard-row ${idx === 0 ? 'is-leader' : ''} pop-in` },
        el('span', { className: 'scoreboard-row__rank' }, `#${idx + 1}`),
        createPlayerTag(p, { isMe: p.uid === state.uid, isHost: p.uid === room.host, size: 'md' }),
        el(
          'div',
          { className: 'scoreboard-row__scores' },
          delta > 0 ? el('span', { className: 'delta-pill' }, `+${delta}`) : null,
          el('span', { className: 'score-value' }, `${score}`)
        )
      );
      board.appendChild(row);
    });

    stageMount.appendChild(
      el(
        'div',
        { className: 'panel stack stack--sm' },
        el('h2', { className: 'section-title' }, `Standings After Round ${room.round}`),
        board
      )
    );

    renderHostControls(true);
  }

  function renderCardStep(revealIndex, scoring) {
    const room = state.room;
    const order = room.order || [];
    const ansId = order[revealIndex];
    const answer = state.roundData.answersById.get(ansId);
    const authorUid = state.roundData.authorsByAnswerId.get(ansId);
    const author = authorUid ? state.playersByUid.get(authorUid) : null;
    const authorAvatar = getAvatar(author?.avatar);

    phasePill.textContent = `REVEAL ${revealIndex + 1} OF ${order.length}`;
    clearNode(stageMount);

    // 3D flip card
    const flipCard = el(
      'div',
      { className: 'flip-card' },
      el(
        'div',
        { className: 'flip-card__inner' },
        el(
          'div',
          { className: 'flip-card__face flip-card__front' },
          el('span', { className: 'eyebrow' }, 'WHO WROTE THIS?!'),
          el('p', { className: 'reveal-answer-text' }, answer ? `“${answer.text}”` : '…'),
          el('span', { className: 'flip-hint' }, 'Drumroll…')
        ),
        el(
          'div',
          {
            className: 'flip-card__face flip-card__back',
            style: { '--author-color': authorAvatar.color }
          },
          el('span', { className: 'eyebrow' }, 'WRITTEN BY'),
          el(
            'div',
            { className: 'reveal-author' },
            createAvatarBadge(author?.avatar, 'lg'),
            el('h2', { className: 'reveal-author__name' }, author?.name || 'Mystery Player')
          ),
          el('p', { className: 'reveal-quote' }, answer ? `“${answer.text}”` : '')
        )
      )
    );

    // Guesses breakdown (shown as card flips)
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
            ? el('span', { className: 'result-badge result-badge--correct' }, `✓ +${POINTS_PER_CORRECT_GUESS} pt`)
            : el(
                'span',
                { className: 'result-badge result-badge--wrong' },
                guessedPlayer ? `✗ guessed ${guessedPlayer.name}` : '✗ no guess'
              )
        )
      );
    }

    const breakdownPanel = el(
      'div',
      { className: 'panel stack stack--sm reveal-breakdown is-hidden-until-flip' },
      el(
        'div',
        { className: 'panel-header' },
        el('h3', { className: 'section-title' }, 'Who Nailed It?'),
        el(
          'span',
          { className: 'count-pill' },
          winnersSet.size === 0 ? 'Nobody!' : `${winnersSet.size} right`
        )
      ),
      guessRows.length > 0
        ? el('ul', { className: 'guess-result-list' }, ...guessRows)
        : el('p', { className: 'muted-note' }, 'No guesses on this card.')
    );

    // Live mini-scoreboard that ticks up when points land
    const scoreNodes = new Map();
    const sortedBefore = [...state.players].sort((a, b) => {
      const sa = scoring.scoresAfter.get(a.uid) ?? 0;
      const sb = scoring.scoresAfter.get(b.uid) ?? 0;
      return sb - sa || a.name.localeCompare(b.name);
    });

    const miniList = el('div', { className: 'mini-scoreboard' });
    for (const p of sortedBefore) {
      const beforeVal = scoring.scoresBefore.get(p.uid) ?? 0;
      const gained = scoring.currentCardPoints.get(p.uid) || 0;
      const valEl = el('span', { className: 'mini-score__val' }, String(beforeVal));
      const flyEl = gained > 0 ? el('span', { className: 'fly-point' }, `+${gained}`) : null;

      const chip = el(
        'div',
        { className: `mini-score ${gained > 0 ? 'has-gain' : ''}` },
        createAvatarBadge(p.avatar, 'sm'),
        el('span', { className: 'mini-score__name' }, p.name),
        valEl,
        flyEl
      );
      scoreNodes.set(p.uid, { chip, valEl, gained });
      miniList.appendChild(chip);
    }

    stageMount.appendChild(
      el(
        'div',
        { className: 'prompt-mini' },
        el('span', { className: 'prompt-mini__label' }, 'PROMPT: '),
        el('span', {}, room.prompt || '')
      )
    );
    stageMount.appendChild(flipCard);
    stageMount.appendChild(breakdownPanel);
    stageMount.appendChild(
      el('div', { className: 'panel stack stack--xs' }, el('span', { className: 'eyebrow' }, 'SCOREBOARD'), miniList)
    );

    renderHostControls(false);

    // Animate the flip + score bump cleanly
    clearStepTimers();
    flipTimer = window.setTimeout(() => {
      if (destroyed) return;
      flipCard.classList.add('is-flipped');
      breakdownPanel.classList.remove('is-hidden-until-flip');
      playFlip();

      scoreTimer = window.setTimeout(() => {
        if (destroyed) return;
        let anyoneScored = false;
        for (const [uid, refs] of scoreNodes.entries()) {
          const afterVal = scoring.scoresAfter.get(uid) ?? 0;
          refs.valEl.textContent = String(afterVal);
          if (refs.gained > 0) {
            anyoneScored = true;
            refs.chip.classList.add('is-scored');
          }
        }
        if (anyoneScored) playPoint();
      }, 420);
    }, 650);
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
          el('p', { className: 'loading-panel__text' }, 'Tallying the votes…')
        )
      );
      return;
    }

    const order = state.room.order || [];
    const idx = state.room.revealIndex || 0;
    const isScoreboardStep = order.length === 0 || idx >= order.length;

    // Avoid restarting flip animation on minor room updates for the same revealIndex.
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

  // Load answers (if needed), authors, and guesses ONCE at the start of reveal.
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

      state.roundData.authorsByAnswerId = new Map();
      state.roundData.authorsByUid = new Map();
      for (const a of authors) {
        if (a.answerId && a.uid) {
          state.roundData.authorsByAnswerId.set(a.answerId, a.uid);
          state.roundData.authorsByUid.set(a.uid, a.answerId);
        }
      }

      state.roundData.guessesByUid = new Map();
      for (const g of guesses) {
        state.roundData.guessesByUid.set(g.uid, g.guesses || {});
      }

      state.roundData.revealLoaded = true;
      render();
    } catch (err) {
      if (!destroyed) {
        showToast(err?.message || 'Failed to load reveal data.', 'error');
      }
    }
  }

  function tick() {
    const r = state.room;
    if (!r) return;
    const endsAtMs = timestampToMillis(r.phaseEndsAt);
    if (endsAtMs === null) return;
    timer.update(endsAtMs - Date.now(), r.phaseDuration);
  }

  render();
  loadRevealData();
  tick();
  const intervalId = window.setInterval(tick, 250);

  return {
    update: render,
    destroy() {
      destroyed = true;
      clearStepTimers();
      clearInterval(intervalId);
    }
  };
}
