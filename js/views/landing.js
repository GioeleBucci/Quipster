import { MAX_NAME_LENGTH, ROOM_CODE_LENGTH } from '../constants.js';
import { createRoom, joinRoom, normalizeRoomCode } from '../firebase.js';
import { playJoin, playPop } from '../sound.js';
import {
  enterRoom,
  loadSavedProfile,
  savePlayerProfile,
  state
} from '../state.js';
import { clearNode, el, sanitizePlayerName, showToast } from '../ui.js';

export function mountLandingView(container, { onRoomError }) {
  clearNode(container);

  const saved = loadSavedProfile();
  let mode = state.prefillJoinCode ? 'join' : 'create';
  let busy = false;

  const errorBox = el('div', { className: 'inline-error hidden', role: 'alert' });

  const nameInput = el('input', {
    id: 'player-name-input',
    type: 'text',
    className: 'input',
    placeholder: 'e.g. Captain Chaos',
    maxlength: MAX_NAME_LENGTH,
    autocomplete: 'nickname',
    value: saved.name
  });

  const codeInput = el('input', {
    id: 'room-code-input',
    type: 'text',
    className: 'input input--code',
    placeholder: 'WXYZ',
    maxlength: ROOM_CODE_LENGTH,
    autocomplete: 'off',
    autocapitalize: 'characters',
    spellcheck: 'false',
    value: state.prefillJoinCode || ''
  });

  codeInput.addEventListener('input', () => {
    const clean = normalizeRoomCode(codeInput.value);
    if (codeInput.value !== clean) codeInput.value = clean;
    clearError();
  });

  nameInput.addEventListener('input', () => clearError());

  const codeGroup = el(
    'div',
    { className: `field ${mode === 'join' ? '' : 'hidden'}` },
    el('label', { className: 'field__label', for: 'room-code-input' }, '4-Letter Room Code'),
    codeInput
  );

  const tabCreate = el(
    'button',
    {
      type: 'button',
      className: `tab-btn ${mode === 'create' ? 'is-active' : ''}`,
      'aria-pressed': String(mode === 'create'),
      onClick: () => setMode('create')
    },
    'Host a Room'
  );

  const tabJoin = el(
    'button',
    {
      type: 'button',
      className: `tab-btn ${mode === 'join' ? 'is-active' : ''}`,
      'aria-pressed': String(mode === 'join'),
      onClick: () => setMode('join')
    },
    'Join a Room'
  );

  const submitBtn = el(
    'button',
    {
      type: 'submit',
      className: 'btn btn--lg btn--yellow btn--full'
    },
    mode === 'create' ? 'CREATE ROOM' : 'JOIN GAME'
  );

  function setMode(nextMode) {
    mode = nextMode;
    playPop();
    tabCreate.classList.toggle('is-active', mode === 'create');
    tabCreate.setAttribute('aria-pressed', String(mode === 'create'));
    tabJoin.classList.toggle('is-active', mode === 'join');
    tabJoin.setAttribute('aria-pressed', String(mode === 'join'));
    codeGroup.classList.toggle('hidden', mode !== 'join');
    submitBtn.textContent = mode === 'create' ? 'CREATE ROOM' : 'JOIN GAME';
    clearError();
    if (mode === 'join') codeInput.focus();
  }

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.classList.remove('hidden');
  }

  function clearError() {
    errorBox.textContent = '';
    errorBox.classList.add('hidden');
  }

  const form = el(
    'form',
    {
      className: 'landing-form',
      novalidate: true,
      onSubmit: async (e) => {
        e.preventDefault();
        if (busy) return;
        clearError();

        const cleanName = sanitizePlayerName(nameInput.value);
        if (!cleanName) {
          showError('Pick a display name (1–16 characters) so your friends know who you are!');
          nameInput.focus();
          return;
        }
        nameInput.value = cleanName;
        // Initial avatar is auto-deduplicated and editable once inside the lobby.
        const initialAvatar = saved.avatar;
        savePlayerProfile(cleanName, initialAvatar);

        if (mode === 'join') {
          const code = normalizeRoomCode(codeInput.value);
          if (code.length !== ROOM_CODE_LENGTH) {
            showError('Enter a valid 4-letter room code.');
            codeInput.focus();
            return;
          }
        }

        busy = true;
        submitBtn.disabled = true;
        submitBtn.textContent = mode === 'create' ? 'OPENING STAGE…' : 'JOINING…';

        try {
          if (mode === 'create') {
            const code = await createRoom({
              hostUid: state.uid,
              playerName: cleanName,
              avatar: initialAvatar
            });
            state.prefillJoinCode = '';
            playJoin();
            enterRoom(code, onRoomError);
          } else {
            const code = normalizeRoomCode(codeInput.value);
            const result = await joinRoom({
              code,
              uid: state.uid,
              playerName: cleanName,
              avatar: initialAvatar
            });
            state.prefillJoinCode = '';
            playJoin();
            if (result.rejoined) {
              showToast(`Welcome back to room ${result.code}!`, 'success');
            }
            enterRoom(result.code, onRoomError);
          }
        } catch (err) {
          showError(err?.message || 'Something went wrong. Please try again.');
          busy = false;
          submitBtn.disabled = false;
          submitBtn.textContent = mode === 'create' ? 'CREATE ROOM' : 'JOIN GAME';
        }
      }
    },
    el('div', { className: 'tab-bar', role: 'group', 'aria-label': 'Game mode' }, tabCreate, tabJoin),
    codeGroup,
    el(
      'div',
      { className: 'field' },
      el('label', { className: 'field__label', for: 'player-name-input' }, 'Your Name (max 16)'),
      nameInput
    ),
    el('p', { className: 'muted-note' }, 'You’ll pick your unique avatar once you’re inside the lobby.'),
    errorBox,
    submitBtn
  );

  const hero = el(
    'section',
    { className: 'view-enter stack stack--lg' },
    el(
      'div',
      { className: 'hero-title' },
      el('div', { className: 'hero-eyebrow' }, 'THE PARTY GUESSING GAME'),
      el('h1', { className: 'display-title' }, 'WHO WROTE THAT?!'),
      el(
        'p',
        { className: 'hero-subtitle' },
        'Write anonymous answers. Expose your friends. 3–8 players on their phones.'
      )
    ),
    el('div', { className: 'panel' }, form)
  );

  container.appendChild(hero);

  return {
    update() {},
    destroy() {}
  };
}
