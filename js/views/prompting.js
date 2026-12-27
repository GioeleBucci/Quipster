import { getAvatar, isFinalRound, MAX_PROMPT_LENGTH } from '../constants.js';
import { submitCustomPrompt } from '../firebase.js';
import {
  clearPromptAuthor,
  endGameEarly,
  selectPromptAuthor,
  useRandomPromptInstead
} from '../host.js';
import { t } from '../i18n.js';
import { createTutorialWriteSvg } from '../icons.js';
import {
  playFinalRoundHype,
  playPop,
  playPromptChosen,
  playPromptCue,
  playSubmit
} from '../sound.js';
import { isHost, state } from '../state.js';
import {
  clearNode,
  createAvatarBadge,
  createFinalMultiplierPill,
  el,
  sanitizePromptText,
  showConfirmModal,
  showToast
} from '../ui.js';

export function mountPromptingView(container) {
  clearNode(container);

  const room = state.room;
  const round = room.round;
  const finalRound = isFinalRound(round, room.totalRounds);

  let destroyed = false;
  let busy = false;
  let renderedSubStateKey = '';
  let lastAuthorUid = room.promptAuthor || null;

  if (finalRound) {
    playFinalRoundHype();
  } else {
    playPromptCue();
  }
  if (room.promptAuthor && room.promptAuthor === state.uid) {
    playPromptChosen();
  }

  const pillsGroup = el(
    'div',
    { className: 'phase-pills-group' },
    el(
      'span',
      { className: 'phase-pill' },
      t('prompting.pill', { round, total: room.totalRounds })
    ),
    finalRound ? createFinalMultiplierPill() : null
  );

  const stageMount = el('div', { className: 'stack stack--md' });
  const hostControlsMount = el('div', { className: 'host-controls' });

  const root = el(
    'section',
    { className: 'view-enter stack stack--md prompting-view' },
    el('div', { className: 'phase-header' }, pillsGroup),
    stageMount,
    hostControlsMount
  );

  container.appendChild(root);

  function renderHostControls() {
    clearNode(hostControlsMount);
    if (!isHost() || !state.room) return;

    const hasAuthor = Boolean(state.room.promptAuthor);
    const actions = [];

    if (hasAuthor) {
      const reassignBtn = el(
        'button',
        {
          type: 'button',
          className: 'btn btn--cyan btn--sm',
          onClick: async () => {
            playPop();
            reassignBtn.disabled = true;
            try {
              await clearPromptAuthor();
            } catch (err) {
              showToast(err?.message || t('prompting.pickErr'), 'error');
              reassignBtn.disabled = false;
            }
          }
        },
        t('prompting.pickSomeoneElse')
      );
      actions.push(reassignBtn);
    }

    const randomBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn--yellow btn--sm',
        onClick: async () => {
          playPop();
          randomBtn.disabled = true;
          try {
            await useRandomPromptInstead();
          } catch (err) {
            showToast(err?.message || t('prompting.randomErr'), 'error');
            randomBtn.disabled = false;
          }
        }
      },
      t('prompting.useRandom')
    );
    actions.push(randomBtn);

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
    actions.push(endBtn);

    hostControlsMount.appendChild(
      el(
        'div',
        { className: 'host-bar' },
        el('span', { className: 'host-bar__label' }, t('host.controlsLabel')),
        el('div', { className: 'host-bar__actions' }, ...actions)
      )
    );
  }

  function renderPickerState() {
    clearNode(stageMount);

    if (!isHost()) {
      stageMount.appendChild(
        el(
          'div',
          { className: 'panel panel--center waiting-card pop-in' },
          el('div', { className: 'prompting-hero-icon', 'aria-hidden': 'true' }, createTutorialWriteSvg()),
          el('span', { className: 'eyebrow' }, t('prompting.specialEyebrow')),
          el('h1', { className: 'section-title' }, t('prompting.waitingHostTitle')),
          el('p', { className: 'waiting-card__sub' }, t('prompting.waitingHostDesc'))
        )
      );
      return;
    }

    const grid = el('div', { className: 'prompt-picker-grid' });
    for (const p of state.players) {
      const av = getAvatar(p.avatar);
      const isMe = p.uid === state.uid;
      const btn = el(
        'button',
        {
          type: 'button',
          className: 'prompt-picker-btn',
          style: { '--player-color': av.color },
          onClick: async () => {
            if (busy) return;
            busy = true;
            playPop();
            btn.disabled = true;
            try {
              await selectPromptAuthor(p.uid);
            } catch (err) {
              showToast(err?.message || t('prompting.pickErr'), 'error');
              btn.disabled = false;
            } finally {
              busy = false;
            }
          }
        },
        createAvatarBadge(p.avatar, 'md'),
        el(
          'span',
          { className: 'prompt-picker-btn__name' },
          p.name,
          isMe ? el('span', { className: 'mini-badge mini-badge--cyan' }, t('player.you')) : null
        )
      );
      grid.appendChild(btn);
    }

    stageMount.appendChild(
      el(
        'div',
        { className: 'panel stack stack--md pop-in' },
        el(
          'div',
          { className: 'stack stack--xs' },
          el('span', { className: 'eyebrow' }, t('prompting.specialEyebrow')),
          el('h1', { className: 'section-title' }, t('prompting.pickTitle')),
          el('p', { className: 'muted-note' }, t('prompting.pickDesc'))
        ),
        grid
      )
    );
  }

  function renderWriterState() {
    clearNode(stageMount);

    let submitting = false;

    const textarea = el('textarea', {
      id: 'custom-prompt-input',
      className: 'textarea',
      rows: 3,
      maxlength: MAX_PROMPT_LENGTH,
      placeholder: t('prompting.writerPlaceholder')
    });

    const counter = el(
      'span',
      { className: 'char-counter', 'aria-live': 'polite' },
      `0 / ${MAX_PROMPT_LENGTH}`
    );
    const inlineError = el('div', { className: 'inline-error hidden', role: 'alert' });

    const submitBtn = el(
      'button',
      {
        type: 'submit',
        className: 'btn btn--lg btn--lime btn--full'
      },
      t('prompting.submitBtn')
    );

    textarea.addEventListener('input', () => {
      const len = textarea.value.length;
      counter.textContent = `${len} / ${MAX_PROMPT_LENGTH}`;
      counter.classList.toggle('is-near-limit', len >= MAX_PROMPT_LENGTH - 20);
      inlineError.classList.add('hidden');
    });

    const form = el(
      'form',
      {
        className: 'panel stack stack--sm pop-in',
        onSubmit: async (e) => {
          e.preventDefault();
          if (submitting) return;

          const clean = sanitizePromptText(textarea.value);
          if (!clean) {
            inlineError.textContent = t('prompting.errEmpty');
            inlineError.classList.remove('hidden');
            textarea.focus();
            return;
          }

          submitting = true;
          submitBtn.disabled = true;
          submitBtn.textContent = t('prompting.submitting');

          try {
            const ok = await submitCustomPrompt({
              code: state.roomCode,
              uid: state.uid,
              round,
              prompt: clean
            });
            if (ok) {
              playSubmit();
            } else {
              submitting = false;
              submitBtn.disabled = false;
              submitBtn.textContent = t('prompting.submitBtn');
              inlineError.textContent = t('prompting.errClosed');
              inlineError.classList.remove('hidden');
            }
          } catch (err) {
            submitting = false;
            submitBtn.disabled = false;
            submitBtn.textContent = t('prompting.submitBtn');
            inlineError.textContent =
              err?.code === 'permission-denied'
                ? t('prompting.errClosed')
                : err?.message || t('prompting.errGeneric');
            inlineError.classList.remove('hidden');
          }
        }
      },
      el('span', { className: 'prompt-unlimited-pill' }, t('prompting.writerUnlimited')),
      el(
        'div',
        { className: 'field-header' },
        el('label', { className: 'field__label', for: 'custom-prompt-input' }, t('prompting.writerLabel')),
        counter
      ),
      textarea,
      el('p', { className: 'muted-note' }, t('prompting.writerTip')),
      inlineError,
      submitBtn
    );

    stageMount.appendChild(
      el(
        'div',
        { className: 'prompt-card prompt-card--writer' },
        el('span', { className: 'prompt-card__label' }, t('prompting.writerEyebrow')),
        el('h1', { className: 'prompt-card__text' }, t('prompting.writerTitle'))
      )
    );
    stageMount.appendChild(form);
    textarea.focus();
  }

  function renderWaitingForWriterState(authorUid) {
    clearNode(stageMount);
    const author = state.playersByUid.get(authorUid);
    const name = author?.name || t('player.unknown');

    stageMount.appendChild(
      el(
        'div',
        { className: 'panel panel--center waiting-card pop-in' },
        createAvatarBadge(author?.avatar, 'lg'),
        el('h2', { className: 'section-title' }, t('prompting.writingTitle', { name })),
        el('p', { className: 'waiting-card__sub' }, t('prompting.writingDesc'))
      )
    );
  }

  function render() {
    if (destroyed || !state.room) return;
    const authorUid = state.room.promptAuthor || null;
    const hostFlag = isHost();

    if (authorUid && authorUid !== lastAuthorUid && authorUid === state.uid) {
      playPromptChosen();
    }
    lastAuthorUid = authorUid;

    let subStateKey;
    if (!authorUid) {
      const rosterSig = hostFlag ? state.players.map((p) => `${p.uid}:${p.avatar}`).join(',') : '';
      subStateKey = `picker:${hostFlag}:${rosterSig}`;
    } else if (authorUid === state.uid) {
      subStateKey = `writer:${authorUid}`;
    } else {
      subStateKey = `waiting:${authorUid}`;
    }

    if (subStateKey !== renderedSubStateKey) {
      renderedSubStateKey = subStateKey;
      if (!authorUid) {
        renderPickerState();
      } else if (authorUid === state.uid) {
        renderWriterState();
      } else {
        renderWaitingForWriterState(authorUid);
      }
    }

    renderHostControls();
  }

  render();

  return {
    update: render,
    destroy() {
      destroyed = true;
    }
  };
}
