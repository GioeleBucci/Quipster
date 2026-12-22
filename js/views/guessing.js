import { getAvatar } from '../constants.js';
import {
  fetchOwnAuthorDoc,
  fetchOwnGuessDoc,
  fetchRoundAnswers,
  submitGuesses,
  timestampToMillis
} from '../firebase.js';
import { advanceFromGuessing, endGameEarly } from '../host.js';
import { playBuzzer, playPop, playSubmit, playTick } from '../sound.js';
import { isHost, state } from '../state.js';
import {
  clearNode,
  createAvatarBadge,
  createTimerBar,
  el,
  showConfirmModal,
  showToast
} from '../ui.js';

export function mountGuessingView(container) {
  clearNode(container);

  const room = state.room;
  const round = room.round;
  let destroyed = false;
  let submitting = false;
  let lastTickSec = null;
  let buzzerPlayed = false;

  // Map<answerId, guessedUid>
  const assignments = new Map();
  let selectedAnswerId = null;

  const timer = createTimerBar();
  const roundPill = el('span', { className: 'phase-pill' }, `ROUND ${round} · GUESS WHO`);
  const promptBanner = el(
    'div',
    { className: 'prompt-mini' },
    el('span', { className: 'prompt-mini__label' }, 'PROMPT: '),
    el('span', {}, room.prompt || '')
  );

  const bodyMount = el('div', { className: 'stack stack--md' });
  const hostControlsMount = el('div', { className: 'host-controls' });

  const root = el(
    'section',
    { className: 'view-enter stack stack--md guessing-view' },
    el('div', { className: 'phase-header' }, roundPill, timer.node),
    promptBanner,
    bodyMount,
    hostControlsMount
  );

  container.appendChild(root);

  function getOrderedAnswers() {
    const order = state.room?.order || [];
    const byId = state.roundData.answersById;
    const list = [];
    for (const id of order) {
      const ans = byId.get(id);
      if (ans) list.push(ans);
    }
    return list;
  }

  function getAssignableAnswers() {
    const myAnswerId = state.roundData.myAnswerId;
    return getOrderedAnswers().filter((a) => a.id !== myAnswerId);
  }

  function getCandidatePlayers() {
    // Players can never assign themselves to someone else's answer.
    return state.players.filter((p) => p.uid !== state.uid);
  }

  function pickNextUnassigned(assignable) {
    const next = assignable.find((a) => !assignments.has(a.id));
    selectedAnswerId = next ? next.id : null;
  }

  function renderHostControls() {
    clearNode(hostControlsMount);
    if (!isHost()) return;

    const guessedCount = state.hostCounts.round === round ? state.hostCounts.guesses : null;
    const skipLabel =
      guessedCount !== null
        ? `Skip Waiting (${guessedCount}/${state.players.length} in)`
        : 'Skip Waiting';

    const skipBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn--cyan btn--sm',
        onClick: async () => {
          playPop();
          skipBtn.disabled = true;
          try {
            await advanceFromGuessing();
          } catch (err) {
            showToast(err?.message || 'Could not advance.', 'error');
            skipBtn.disabled = false;
          }
        }
      },
      skipLabel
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
        el('span', { className: 'host-bar__label' }, 'HOST CONTROLS'),
        el('div', { className: 'host-bar__actions' }, skipBtn, endBtn)
      )
    );
  }

  function renderBody() {
    if (destroyed) return;
    clearNode(bodyMount);

    if (!state.roundData.answersLoaded) {
      bodyMount.appendChild(
        el(
          'div',
          { className: 'panel panel--center loading-panel' },
          el('div', { className: 'spinner', 'aria-hidden': 'true' }),
          el('p', { className: 'loading-panel__text' }, 'Shuffling answers…')
        )
      );
      renderHostControls();
      return;
    }

    if (state.roundData.myGuessSubmitted) {
      const total = state.players.length;
      const roomSubmitted =
        typeof state.room?.submittedCount === 'number' ? state.room.submittedCount : null;
      const hostSubmitted =
        isHost() && state.hostCounts.round === round ? state.hostCounts.guesses : null;

      let submitted = hostSubmitted !== null ? hostSubmitted : roomSubmitted;
      if (submitted === null) {
        submitted = 1;
      } else {
        submitted = Math.max(submitted, 1);
      }

      const remaining = Math.max(0, total - submitted);
      const waitMsg =
        remaining === 0
          ? 'Everyone locked in! Starting the big reveal…'
          : `Waiting for ${remaining} more player${remaining === 1 ? '' : 's'}…`;

      bodyMount.appendChild(
        el(
          'div',
          { className: 'panel panel--center waiting-card pop-in' },
          el('div', { className: 'waiting-card__emoji', 'aria-hidden': 'true' }, '🕵️'),
          el('h2', { className: 'section-title' }, 'Guesses Locked In!'),
          el('p', { className: 'waiting-card__sub' }, waitMsg)
        )
      );
      renderHostControls();
      return;
    }

    const ordered = getOrderedAnswers();
    const assignable = getAssignableAnswers();
    const candidates = getCandidatePlayers();
    const requiredMatches = Math.min(assignable.length, candidates.length);

    if (selectedAnswerId && !assignable.some((a) => a.id === selectedAnswerId)) {
      selectedAnswerId = null;
    }
    if (!selectedAnswerId && assignable.length > 0) {
      pickNextUnassigned(assignable);
    }

    const usedUids = new Set(assignments.values());

    // Instruction header
    const instructions = el(
      'p',
      { className: 'guess-instructions' },
      assignable.length === 0
        ? 'Only your answer made it in this round — tap Ready to continue!'
        : 'Tap a card, then tap who you think wrote it. Each player can only be used once.'
    );

    // Answer card stack
    const cardsList = el('div', { className: 'answer-stack' });
    ordered.forEach((ans, idx) => {
      const isMine = ans.id === state.roundData.myAnswerId;
      const assignedUid = assignments.get(ans.id);
      const assignedPlayer = assignedUid ? state.playersByUid.get(assignedUid) : null;
      const isSelected = !isMine && selectedAnswerId === ans.id;

      const cardClasses = [
        'answer-card',
        isMine ? 'answer-card--mine' : 'answer-card--guessable',
        isSelected ? 'is-selected' : '',
        assignedPlayer ? 'is-assigned' : ''
      ]
        .filter(Boolean)
        .join(' ');

      let slotEl;
      if (isMine) {
        slotEl = el('span', { className: 'yours-stamp' }, '★ YOURS (cannot assign)');
      } else if (assignedPlayer) {
        const av = getAvatar(assignedPlayer.avatar);
        const clearBtn = el(
          'button',
          {
            type: 'button',
            className: 'assigned-pill__clear',
            'aria-label': `Remove ${assignedPlayer.name} from answer ${idx + 1}`,
            onClick: (e) => {
              e.stopPropagation();
              playPop();
              assignments.delete(ans.id);
              selectedAnswerId = ans.id;
              renderBody();
            }
          },
          '×'
        );
        slotEl = el(
          'div',
          { className: 'assigned-pill', style: { '--player-color': av.color } },
          createAvatarBadge(assignedPlayer.avatar, 'sm'),
          el('span', { className: 'assigned-pill__name' }, assignedPlayer.name),
          clearBtn
        );
      } else {
        slotEl = el(
          'span',
          { className: 'assign-prompt' },
          isSelected ? '▼ Tap a player below' : 'Tap to assign'
        );
      }

      const card = el(
        'div',
        {
          className: cardClasses,
          role: isMine ? 'region' : 'button',
          tabindex: isMine ? null : '0',
          'aria-pressed': isMine ? null : String(isSelected),
          onClick: () => {
            if (isMine) return;
            playPop();
            selectedAnswerId = ans.id;
            renderBody();
          },
          onKeydown: (e) => {
            if (isMine) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              playPop();
              selectedAnswerId = ans.id;
              renderBody();
            }
          }
        },
        el(
          'div',
          { className: 'answer-card__top' },
          el('span', { className: 'answer-card__num' }, `#${idx + 1}`),
          slotEl
        ),
        el('p', { className: 'answer-card__text' }, ans.text)
      );

      cardsList.appendChild(card);
    });

    // Sticky player chip dock + submit button
    const chipDock = el('div', { className: 'panel chip-dock' });

    if (assignable.length > 0) {
      chipDock.appendChild(
        el(
          'div',
          { className: 'chip-dock__header' },
          el('span', { className: 'eyebrow' }, 'TAP A PLAYER TO ASSIGN'),
          el('span', { className: 'chip-dock__progress' }, `${assignments.size} / ${requiredMatches} matched`)
        )
      );

      const chipsGrid = el('div', { className: 'chip-grid', role: 'group', 'aria-label': 'Player chips' });
      for (const p of candidates) {
        const isUsed = usedUids.has(p.uid);
        const av = getAvatar(p.avatar);
        const chip = el(
          'button',
          {
            type: 'button',
            className: `player-chip ${isUsed ? 'is-used' : ''}`,
            style: { '--player-color': av.color },
            disabled: isUsed,
            'aria-disabled': String(isUsed),
            onClick: () => {
              if (isUsed) return;
              if (!selectedAnswerId) {
                pickNextUnassigned(assignable);
              }
              if (!selectedAnswerId) {
                showToast('Tap an answer card to reassign it first.', 'info');
                return;
              }
              playPop();
              assignments.set(selectedAnswerId, p.uid);
              pickNextUnassigned(assignable);
              renderBody();
            }
          },
          createAvatarBadge(p.avatar, 'sm'),
          el('span', { className: 'player-chip__name' }, p.name),
          isUsed ? el('span', { className: 'player-chip__check', 'aria-label': 'Assigned' }, '✓') : null
        );
        chipsGrid.appendChild(chip);
      }
      chipDock.appendChild(chipsGrid);
    }

    const readyToSubmit = assignments.size >= requiredMatches && !submitting;
    const remainingToMatch = Math.max(0, requiredMatches - assignments.size);
    const submitLabel = submitting
      ? 'LOCKING IN…'
      : assignable.length === 0
        ? 'READY FOR REVEAL!'
        : remainingToMatch > 0
          ? `MATCH ${remainingToMatch} MORE TO SUBMIT`
          : 'LOCK IN GUESSES!';

    const submitBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn--lg btn--lime btn--full',
        disabled: !readyToSubmit,
        onClick: async () => {
          if (submitting || assignments.size < requiredMatches) return;
          submitting = true;
          renderBody();

          const guessesObj = {};
          for (const [ansId, guessedUid] of assignments.entries()) {
            guessesObj[ansId] = guessedUid;
          }

          try {
            await submitGuesses({
              code: state.roomCode,
              uid: state.uid,
              round,
              guesses: guessesObj
            });
            state.roundData.myGuessSubmitted = true;
            playSubmit();
            renderBody();
          } catch (err) {
            submitting = false;
            showToast(
              err?.code === 'permission-denied'
                ? 'Time expired or guesses already submitted!'
                : err?.message || 'Could not submit guesses.',
              'error'
            );
            renderBody();
          }
        }
      },
      submitLabel
    );

    chipDock.appendChild(submitBtn);

    bodyMount.appendChild(instructions);
    bodyMount.appendChild(cardsList);
    bodyMount.appendChild(chipDock);
    renderHostControls();
  }

  // Load answers once, own author doc once, and check if we already submitted guesses (reconnect).
  async function loadGuessingData() {
    try {
      const [answers, ownAuthor, ownGuess] = await Promise.all([
        fetchRoundAnswers(state.roomCode, round),
        state.roundData.myAnswerId
          ? Promise.resolve({ answerId: state.roundData.myAnswerId })
          : fetchOwnAuthorDoc(state.roomCode, round, state.uid),
        state.roundData.myGuessSubmitted
          ? Promise.resolve({ id: 'cached' })
          : fetchOwnGuessDoc(state.roomCode, round, state.uid)
      ]);

      if (destroyed || state.room?.round !== round) return;

      state.roundData.answers = answers;
      state.roundData.answersById = new Map(answers.map((a) => [a.id, a]));
      state.roundData.answersLoaded = true;
      state.roundData.myAnswerId = ownAuthor?.answerId || null;
      if (ownGuess) state.roundData.myGuessSubmitted = true;

      renderBody();
    } catch (err) {
      if (!destroyed) {
        showToast(err?.message || 'Failed to load answers.', 'error');
      }
    }
  }

  function tick() {
    const r = state.room;
    if (!r) return;
    const endsAtMs = timestampToMillis(r.phaseEndsAt);
    if (endsAtMs === null) return;
    const remainingMs = endsAtMs - Date.now();
    const secs = timer.update(remainingMs, r.phaseDuration);

    if (secs <= 5 && secs > 0 && secs !== lastTickSec) {
      lastTickSec = secs;
      playTick(true);
    } else if (secs === 0 && !buzzerPlayed) {
      buzzerPlayed = true;
      playBuzzer();
    }
  }

  renderBody();
  loadGuessingData();
  tick();
  const intervalId = window.setInterval(tick, 250);

  return {
    update(reason) {
      if (
        (reason === 'host-counts' || reason === 'room') &&
        !state.roundData.myGuessSubmitted &&
        state.roundData.answersLoaded
      ) {
        renderHostControls();
        return;
      }
      renderBody();
    },
    destroy() {
      destroyed = true;
      clearInterval(intervalId);
    }
  };
}
