import { getAvatar, isFinalRound, URGENCY_WARNING_SECONDS } from '../constants.js';
import {
  fetchOwnAuthorDoc,
  fetchOwnGuessDoc,
  fetchRoundAnswers,
  submitGuesses,
  timestampToMillis
} from '../firebase.js';
import { advanceFromGuessing, endGameEarly } from '../host.js';
import { t } from '../i18n.js';
import { createLockedGuessesIcon } from '../icons.js';
import {
  playAllMatched,
  playAssign,
  playBuzzer,
  playCountdownTick,
  playPhaseStart,
  playPlayerDone,
  playPop,
  playSubmit,
  playUnassign
} from '../sound.js';
import { isHost, state } from '../state.js';
import {
  clearNode,
  createAvatarBadge,
  createFinalMultiplierPill,
  createPromptAuthorBadge,
  createTimerBar,
  el,
  setPromptText,
  setUrgencyLevel,
  showConfirmModal,
  showToast
} from '../ui.js';

export function mountGuessingView(container) {
  clearNode(container);

  const room = state.room;
  const round = room.round;
  const finalRound = isFinalRound(round, room.totalRounds);
  let destroyed = false;
  let submitting = false;
  let lastTickSec = null;
  let buzzerPlayed = false;
  let prevSubmittedCount = typeof room.submittedCount === 'number' ? room.submittedCount : 0;

  playPhaseStart();

  // Map<answerId, guessedUid>
  const assignments = new Map();
  let selectedAnswerId = null;

  const timer = createTimerBar();
  const roundPill = el(
    'div',
    { className: 'phase-pills-group' },
    el('span', { className: 'phase-pill' }, t('guessing.pill', { round })),
    finalRound ? createFinalMultiplierPill() : null
  );
  const promptAuthorBadge = createPromptAuthorBadge(room.promptAuthor, state.playersByUid);
  const promptBanner = el(
    'div',
    { className: 'prompt-mini' },
    el('span', { className: 'prompt-mini__label' }, t('guessing.promptPrefix')),
    setPromptText(el('span'), room.prompt || ''),
    promptAuthorBadge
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
    const myAnswerId = state.roundData.myAnswerId;
    const others = [];
    let mine = null;
    for (const id of order) {
      const ans = byId.get(id);
      if (!ans) continue;
      if (id === myAnswerId) {
        mine = ans;
      } else {
        others.push(ans);
      }
    }
    if (mine) others.push(mine);
    return others;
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

  function getSubmittedCount() {
    const roomSubmitted =
      typeof state.room?.submittedCount === 'number' ? state.room.submittedCount : 0;
    const hostSubmitted =
      isHost() && state.hostCounts.round === round ? state.hostCounts.guesses : 0;
    const floor = state.roundData.myGuessSubmitted ? 1 : 0;
    return Math.max(hostSubmitted, roomSubmitted, floor);
  }

  function renderHostControls() {
    clearNode(hostControlsMount);
    if (!isHost()) return;

    const total = state.players.length;
    const submitted = Math.min(total, getSubmittedCount());
    const skipLabel =
      total > 0
        ? t('answering.skipWaitingCount', { count: submitted, total })
        : t('answering.skipWaiting');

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
            showToast(err?.message || t('guessing.advanceErr'), 'error');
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
        el('span', { className: 'host-bar__label' }, t('host.controlsLabel')),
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
          el('p', { className: 'loading-panel__text' }, t('guessing.loading'))
        )
      );
      renderHostControls();
      return;
    }

    if (state.roundData.myGuessSubmitted) {
      const total = state.players.length;
      const submitted = getSubmittedCount();
      const remaining = Math.max(0, total - submitted);
      const waitMsg =
        remaining === 0
          ? t('guessing.allIn')
          : t('guessing.waitingFor', { n: remaining });

      bodyMount.appendChild(
        el(
          'div',
          { className: 'panel panel--center waiting-card pop-in' },
          createLockedGuessesIcon(),
          el('h2', { className: 'section-title' }, t('guessing.lockedTitle')),
          el('p', { className: 'waiting-card__sub' }, waitMsg)
        )
      );
      renderHostControls();
      return;
    }

    const ordered = getOrderedAnswers();
    const assignable = getAssignableAnswers();
    const candidates = getCandidatePlayers();
    const candidateUids = new Set(candidates.map((p) => p.uid));
    for (const [ansId, assignedUid] of Array.from(assignments.entries())) {
      if (!candidateUids.has(assignedUid)) {
        assignments.delete(ansId);
      }
    }
    const requiredMatches = Math.min(assignable.length, candidates.length);

    if (selectedAnswerId && !assignable.some((a) => a.id === selectedAnswerId)) {
      selectedAnswerId = null;
    }
    if (!selectedAnswerId && assignable.length > 0) {
      pickNextUnassigned(assignable);
    }

    const usedUids = new Set(assignments.values());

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
        slotEl = el('span', { className: 'yours-stamp' }, t('guessing.yoursStamp'));
      } else if (assignedPlayer) {
        const av = getAvatar(assignedPlayer.avatar);
        const clearBtn = el(
          'button',
          {
            type: 'button',
            className: 'assigned-pill__clear',
            'aria-label': t('guessing.removeAria', { name: assignedPlayer.name, num: idx + 1 }),
            onClick: (e) => {
              e.stopPropagation();
              playUnassign();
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
          isSelected ? t('guessing.tapBelow') : t('guessing.tapToAssign')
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

    const chipDock = el('div', { className: 'panel chip-dock' });

    if (assignable.length > 0) {
      chipDock.appendChild(
        el(
          'div',
          { className: 'chip-dock__header' },
          el('span', { className: 'eyebrow' }, t('guessing.dockEyebrow')),
          el(
            'span',
            { className: 'chip-dock__progress' },
            t('guessing.matched', { count: assignments.size, total: requiredMatches })
          )
        )
      );

      const chipsGrid = el('div', { className: 'chip-grid', role: 'group', 'aria-label': t('guessing.chipsAria') });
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
                showToast(t('guessing.reassignToast'), 'info');
                return;
              }
              assignments.set(selectedAnswerId, p.uid);
              if (assignments.size >= requiredMatches) {
                playAllMatched();
              } else {
                playAssign();
              }
              pickNextUnassigned(assignable);
              renderBody();
            }
          },
          createAvatarBadge(p.avatar, 'sm'),
          el('span', { className: 'player-chip__name' }, p.name),
          isUsed ? el('span', { className: 'player-chip__check', 'aria-label': t('guessing.assignedAria') }, '✓') : null
        );
        chipsGrid.appendChild(chip);
      }
      chipDock.appendChild(chipsGrid);
    }

    const readyToSubmit = assignments.size >= requiredMatches && !submitting;
    const remainingToMatch = Math.max(0, requiredMatches - assignments.size);
    const submitLabel = submitting
      ? t('guessing.lockingIn')
      : assignable.length === 0
        ? t('guessing.readyBtn')
        : remainingToMatch > 0
          ? t('guessing.matchMoreBtn', { n: remainingToMatch })
          : t('guessing.submitBtn');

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
            prevSubmittedCount = Math.max(prevSubmittedCount, getSubmittedCount());
            setUrgencyLevel('none');
            playSubmit();
            renderBody();
          } catch (err) {
            submitting = false;
            showToast(
              err?.code === 'permission-denied'
                ? t('guessing.errClosed')
                : err?.message || t('guessing.errGeneric'),
              'error'
            );
            renderBody();
          }
        }
      },
      submitLabel
    );

    chipDock.appendChild(submitBtn);

    if (assignable.length === 0) {
      bodyMount.appendChild(el('p', { className: 'guess-instructions' }, t('guessing.onlyYours')));
    }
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
        showToast(err?.message || t('guessing.loadErr'), 'error');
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
    const unsubmitted = !state.roundData.myGuessSubmitted;

    if (unsubmitted && secs <= URGENCY_WARNING_SECONDS && secs > 0) {
      setUrgencyLevel(secs <= 5 ? 'critical' : 'warn');
      if (secs !== lastTickSec) {
        lastTickSec = secs;
        playCountdownTick(secs);
      }
    } else {
      setUrgencyLevel('none');
    }

    if (secs === 0 && !buzzerPlayed) {
      buzzerPlayed = true;
      setUrgencyLevel('none');
      playBuzzer();
    }
  }

  renderBody();
  loadGuessingData();
  tick();
  const intervalId = window.setInterval(tick, 250);

  return {
    update(reason) {
      const nextCount = getSubmittedCount();
      if (nextCount > prevSubmittedCount) {
        prevSubmittedCount = nextCount;
        playPlayerDone();
      }
      if (state.roundData.myGuessSubmitted) {
        setUrgencyLevel('none');
      }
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
      setUrgencyLevel('none');
    }
  };
}
