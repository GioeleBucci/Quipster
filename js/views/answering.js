import { MAX_ANSWER_LENGTH } from '../constants.js';
import {
  fetchOwnAuthorDoc,
  submitAnswerBatch,
  timestampToMillis
} from '../firebase.js';
import { advanceFromAnswering, endGameEarly } from '../host.js';
import { playBuzzer, playPop, playSubmit, playTick } from '../sound.js';
import { isHost, state } from '../state.js';
import {
  clearNode,
  createTimerBar,
  el,
  sanitizeAnswerText,
  showConfirmModal,
  showToast
} from '../ui.js';

export function mountAnsweringView(container) {
  clearNode(container);

  const room = state.room;
  const round = room.round;
  let submitting = false;
  let lastTickSec = null;
  let buzzerPlayed = false;

  const timer = createTimerBar();

  const roundPill = el('span', { className: 'phase-pill' }, `ROUND ${round} OF ${room.totalRounds}`);
  const promptText = el('h1', { className: 'prompt-card__text' }, room.prompt || '');

  const textarea = el('textarea', {
    id: 'answer-input',
    className: 'textarea',
    rows: 3,
    maxlength: MAX_ANSWER_LENGTH,
    placeholder: 'Type something hilarious… (keep it secret!)'
  });

  const counter = el('span', { className: 'char-counter', 'aria-live': 'polite' }, `0 / ${MAX_ANSWER_LENGTH}`);
  const inlineError = el('div', { className: 'inline-error hidden', role: 'alert' });

  const submitBtn = el(
    'button',
    {
      type: 'submit',
      className: 'btn btn--lg btn--pink btn--full'
    },
    'SUBMIT ANSWER'
  );

  function updateCounter() {
    const len = textarea.value.length;
    counter.textContent = `${len} / ${MAX_ANSWER_LENGTH}`;
    counter.classList.toggle('is-near-limit', len >= MAX_ANSWER_LENGTH - 15);
  }
  textarea.addEventListener('input', () => {
    updateCounter();
    inlineError.classList.add('hidden');
  });

  const formWrap = el(
    'form',
    {
      className: 'panel stack stack--sm',
      onSubmit: async (e) => {
        e.preventDefault();
        if (submitting || state.roundData.myAnswerSubmitted) return;

        const clean = sanitizeAnswerText(textarea.value);
        if (!clean) {
          inlineError.textContent = 'Write an answer before submitting!';
          inlineError.classList.remove('hidden');
          textarea.focus();
          return;
        }

        submitting = true;
        submitBtn.disabled = true;
        submitBtn.textContent = 'SENDING…';

        try {
          const answerId = await submitAnswerBatch({
            code: state.roomCode,
            uid: state.uid,
            round,
            text: clean
          });
          state.roundData.myAnswerSubmitted = true;
          state.roundData.myAnswerId = answerId;
          playSubmit();
          renderBody();
        } catch (err) {
          submitting = false;
          submitBtn.disabled = false;
          submitBtn.textContent = 'SUBMIT ANSWER';
          inlineError.textContent =
            err?.code === 'permission-denied'
              ? 'Time is up or you already submitted for this round!'
              : err?.message || 'Failed to send answer. Try again.';
          inlineError.classList.remove('hidden');
        }
      }
    },
    el(
      'div',
      { className: 'field-header' },
      el('label', { className: 'field__label', for: 'answer-input' }, 'Your Secret Answer'),
      counter
    ),
    textarea,
    inlineError,
    submitBtn
  );

  const waitingText = el('p', { className: 'waiting-card__sub' });
  const submittedWrap = el(
    'div',
    { className: 'panel panel--center waiting-card pop-in hidden' },
    el('div', { className: 'waiting-card__emoji', 'aria-hidden': 'true' }, '🤐'),
    el('h2', { className: 'section-title' }, 'Submitted!'),
    waitingText
  );

  const hostControlsMount = el('div', { className: 'host-controls' });

  const root = el(
    'section',
    { className: 'view-enter stack stack--md' },
    el('div', { className: 'phase-header' }, roundPill, timer.node),
    el(
      'div',
      { className: 'prompt-card' },
      el('span', { className: 'prompt-card__label' }, 'PROMPT'),
      promptText
    ),
    formWrap,
    submittedWrap,
    hostControlsMount
  );

  container.appendChild(root);

  function renderWaitingMessage() {
    const total = state.players.length;
    const roomSubmitted =
      typeof state.room?.submittedCount === 'number' ? state.room.submittedCount : null;
    const hostSubmitted =
      isHost() && state.hostCounts.round === round ? state.hostCounts.answers : null;

    let submitted = hostSubmitted !== null ? hostSubmitted : roomSubmitted;
    if (submitted === null) {
      submitted = state.roundData.myAnswerSubmitted ? 1 : 0;
    } else if (state.roundData.myAnswerSubmitted) {
      submitted = Math.max(submitted, 1);
    }

    const remaining = Math.max(0, total - submitted);
    waitingText.textContent =
      remaining === 0
        ? 'Everyone is in! Moving to guessing…'
        : `Waiting for ${remaining} more player${remaining === 1 ? '' : 's'}…`;
  }

  function renderHostControls() {
    clearNode(hostControlsMount);
    if (!isHost()) return;

    const remaining =
      state.hostCounts.round === round
        ? Math.max(0, state.players.length - state.hostCounts.answers)
        : null;

    const skipLabel =
      remaining !== null
        ? `Skip Waiting (${state.hostCounts.answers}/${state.players.length} in)`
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
            await advanceFromAnswering();
          } catch (err) {
            showToast(err?.message || 'Could not skip phase.', 'error');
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
    const done = state.roundData.myAnswerSubmitted;
    formWrap.classList.toggle('hidden', done);
    submittedWrap.classList.toggle('hidden', !done);
    renderWaitingMessage();
    renderHostControls();
  }

  // On reconnect / refresh during answering, check if we already submitted our answer.
  if (!state.roundData.myAnswerSubmitted && state.roomCode && state.uid) {
    fetchOwnAuthorDoc(state.roomCode, round, state.uid)
      .then((docData) => {
        if (docData && state.room?.round === round && state.room?.phase === 'answering') {
          state.roundData.myAnswerSubmitted = true;
          state.roundData.myAnswerId = docData.answerId;
          renderBody();
        }
      })
      .catch(() => {});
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
  tick();
  const intervalId = window.setInterval(tick, 250);

  if (!state.roundData.myAnswerSubmitted) {
    textarea.focus();
  }

  return {
    update() {
      if (state.room) {
        promptText.textContent = state.room.prompt || '';
      }
      renderBody();
    },
    destroy() {
      clearInterval(intervalId);
    }
  };
}
