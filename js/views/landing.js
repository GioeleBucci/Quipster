import {
  DEFAULT_ANSWER_TIME,
  DEFAULT_GUESS_TIME,
  MAX_NAME_LENGTH,
  normalizeRoomCode,
  ROOM_CODE_LENGTH
} from '../constants.js';
import { getActiveLanguage, t } from '../i18n.js';
import { playJoin, playPop } from '../sound.js';
import {
  enterRoom,
  loadFirebase,
  loadSavedProfile,
  savePlayerProfile,
  setPreferredLanguage,
  startBackgroundAuth,
  state
} from '../state.js';
import {
  clearNode,
  createLanguageToggle,
  el,
  sanitizePlayerName,
  showToast
} from '../ui.js';

export function mountLandingView(container, { onRoomError }) {
  clearNode(container);

  const saved = loadSavedProfile();
  let mode = state.prefillJoinCode ? 'join' : (state.landingMode || 'create');
  let busy = false;

  const errorBox = el('div', { className: 'inline-error hidden', role: 'alert' });

  const initialName = typeof state.draftName === 'string' ? state.draftName : saved.name;
  const nameInput = el('input', {
    id: 'player-name-input',
    type: 'text',
    className: 'input',
    placeholder: t('landing.namePlaceholder'),
    maxlength: MAX_NAME_LENGTH,
    autocomplete: 'nickname',
    value: initialName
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
    value: state.prefillJoinCode || state.draftJoinCode || ''
  });

  codeInput.addEventListener('input', () => {
    const clean = normalizeRoomCode(codeInput.value);
    if (codeInput.value !== clean) codeInput.value = clean;
    state.draftJoinCode = clean;
    clearError();
  });

  nameInput.addEventListener('input', () => {
    state.draftName = nameInput.value;
    clearError();
  });

  const codeGroup = el(
    'div',
    { className: `field ${mode === 'join' ? '' : 'hidden'}` },
    el('label', { className: 'field__label', for: 'room-code-input' }, t('landing.codeLabel')),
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
    t('landing.tabCreate')
  );

  const tabJoin = el(
    'button',
    {
      type: 'button',
      className: `tab-btn ${mode === 'join' ? 'is-active' : ''}`,
      'aria-pressed': String(mode === 'join'),
      onClick: () => setMode('join')
    },
    t('landing.tabJoin')
  );

  const submitBtn = el(
    'button',
    {
      type: 'submit',
      className: 'btn btn--lg btn--yellow btn--full'
    },
    mode === 'create' ? t('landing.createBtn') : t('landing.joinBtn')
  );

  const languageGroup = el(
    'div',
    { className: `lang-field lang-field--landing ${mode === 'create' ? '' : 'hidden'}` },
    el('span', { className: 'field__label' }, t('landing.languageLabel')),
    createLanguageToggle({
      value: getActiveLanguage(),
      ariaLabel: t('landing.languageAria'),
      onChange: (lang) => {
        playPop();
        state.draftName = nameInput.value;
        state.draftJoinCode = codeInput.value;
        state.landingMode = mode;
        setPreferredLanguage(lang);
      }
    })
  );

  function setMode(nextMode) {
    mode = nextMode;
    state.landingMode = mode;
    playPop();
    tabCreate.classList.toggle('is-active', mode === 'create');
    tabCreate.setAttribute('aria-pressed', String(mode === 'create'));
    tabJoin.classList.toggle('is-active', mode === 'join');
    tabJoin.setAttribute('aria-pressed', String(mode === 'join'));
    codeGroup.classList.toggle('hidden', mode !== 'join');
    languageGroup.classList.toggle('hidden', mode !== 'create');
    submitBtn.textContent = mode === 'create' ? t('landing.createBtn') : t('landing.joinBtn');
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
          showError(t('landing.errName'));
          nameInput.focus();
          return;
        }
        nameInput.value = cleanName;
        state.draftName = cleanName;
        // Initial avatar is auto-deduplicated and editable once inside the lobby.
        const initialAvatar = saved.avatar;
        savePlayerProfile(cleanName, initialAvatar);

        if (mode === 'join') {
          const code = normalizeRoomCode(codeInput.value);
          if (code.length !== ROOM_CODE_LENGTH) {
            showError(t('landing.errCode'));
            codeInput.focus();
            return;
          }
        }

        busy = true;
        state.landingSubmitting = true;
        submitBtn.disabled = true;
        submitBtn.textContent = mode === 'create' ? t('landing.opening') : t('landing.joining');

        try {
          // Ensure background Firebase load + anonymous sign-in are complete (instant if already warmed up).
          const [fb] = await Promise.all([loadFirebase(), startBackgroundAuth()]);

          if (mode === 'create') {
            const created = await fb.createRoom({
              hostUid: state.uid,
              playerName: cleanName,
              avatar: initialAvatar,
              settings: {
                answerTime: DEFAULT_ANSWER_TIME,
                guessTime: DEFAULT_GUESS_TIME,
                language: getActiveLanguage()
              }
            });
            state.prefillJoinCode = '';
            state.draftJoinCode = '';
            state.landingMode = '';
            playJoin();
            enterRoom(created.code, onRoomError, {
              initialRoom: created.room,
              initialPlayers: created.players
            });
          } else {
            const code = normalizeRoomCode(codeInput.value);
            const result = await fb.joinRoom({
              code,
              uid: state.uid,
              playerName: cleanName,
              avatar: initialAvatar
            });
            state.prefillJoinCode = '';
            state.draftJoinCode = '';
            state.landingMode = '';
            playJoin();
            if (result.rejoined) {
              showToast(t('landing.welcomeBack', { code: result.code }), 'success');
            }
            enterRoom(result.code, onRoomError, {
              initialRoom: result.room
            });
          }
        } catch (err) {
          showError(err?.message || t('landing.errGeneric'));
          busy = false;
          submitBtn.disabled = false;
          submitBtn.textContent = mode === 'create' ? t('landing.createBtn') : t('landing.joinBtn');
        } finally {
          state.landingSubmitting = false;
        }
      }
    },
    el('div', { className: 'tab-bar', role: 'group', 'aria-label': t('landing.modeAria') }, tabCreate, tabJoin),
    codeGroup,
    el(
      'div',
      { className: 'field' },
      el('label', { className: 'field__label', for: 'player-name-input' }, t('landing.nameLabel')),
      nameInput
    ),
    errorBox,
    submitBtn,
    languageGroup
  );

  const hero = el(
    'section',
    { className: 'view-enter stack stack--lg' },
    el(
      'div',
      { className: 'hero-title' },
      el('div', { className: 'hero-eyebrow' }, t('landing.eyebrow')),
      el('h1', { className: 'display-title' }, t('app.brand'))
    ),
    el('div', { className: 'panel' }, form)
  );

  container.appendChild(hero);

  return {
    update() {},
    destroy() {}
  };
}
