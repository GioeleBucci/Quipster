import { MAX_ANSWER_LENGTH } from '../constants.js';
import {
  fetchOwnAuthorDoc,
  submitAnswerBatch,
  timestampToMillis
} from '../firebase.js';
import { advanceFromAnswering, endGameEarly } from '../host.js';
import { t } from '../i18n.js';
import { createSubmittedIcon } from '../icons.js';
import { playBuzzer, playPop, playSubmit, playTick } from '../sound.js';
import { isHost, state } from '../state.js';
import {
  clearNode,
  createTimerBar,
  el,
  sanitizeAnswerText,
  setPromptText,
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

  const roundPill = el(
    'span',
    { className: 'phase-pill' },
    t('answering.pill', { round, total: room.totalRounds })
  );
  const promptText = setPromptText(el('h1', { className: 'prompt-card__text' }), room.prompt || '');

  const textarea = el('textarea', {
    id: 'answer-input',
    className: 'textarea',
    rows: 3,
    maxlength: MAX_ANSWER_LENGTH,
    placeholder: t('answering.placeholder')
  });

  const counter = el('span', { className: 'char-counter', 'aria-live': 'polite' }, `0 / ${MAX_ANSWER_LENGTH}`);
  const inlineError = el('div', { className: 'inline-error hidden', role: 'alert' });

  const submitBtn = el(
    'button',
    {
      type: 'submit',
      className: 'btn btn--lg btn--pink btn--full'
    },
    t('answering.submitBtn')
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
          inlineError.textContent = t('answering.errEmpty');
          inlineError.classList.remove('hidden');
          textarea.focus();
          return;
        }

        submitting = true;
        submitBtn.disabled = true;
        submitBtn.textContent = t('answering.sending');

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
          submitBtn.textContent = t('answering.submitBtn');
          inlineError.textContent =
            err?.code === 'permission-denied'
              ? t('answering.errClosed')
              : err?.message || t('answering.errGeneric');
          inlineError.classList.remove('hidden');
        }
      }
    },
    el(
      'div',
      { className: 'field-header' },
      el('label', { className: 'field__label', for: 'answer-input' }, t('answering.inputLabel')),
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
    createSubmittedIcon(),
    el('h2', { className: 'section-title' }, t('answering.submittedTitle')),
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
      el('span', { className: 'prompt-card__label' }, t('answering.promptLabel')),
      promptText
    ),
    formWrap,
    submittedWrap,
    hostControlsMount
  );

  container.appendChild(root);

  function getSubmittedCount() {
    const roomSubmitted =
      typeof state.room?.submittedCount === 'number' ? state.room.submittedCount : 0;
    const hostSubmitted =
      isHost() && state.hostCounts.round === round ? state.hostCounts.answers : 0;
    const floor = state.roundData.myAnswerSubmitted ? 1 : 0;
    return Math.max(hostSubmitted, roomSubmitted, floor);
  }

  function renderWaitingMessage() {
    const total = state.players.length;
    const submitted = getSubmittedCount();
    const remaining = Math.max(0, total - submitted);
    waitingText.textContent =
      remaining === 0
        ? t('answering.allIn')
        : t('answering.waitingFor', { n: remaining });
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
            await advanceFromAnswering();
          } catch (err) {
            showToast(err?.message || t('answering.skipErr'), 'error');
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
        setPromptText(promptText, state.room.prompt || '');
      }
      renderBody();
    },
    destroy() {
      clearInterval(intervalId);
    }
  };
}
