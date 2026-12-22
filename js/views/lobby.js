import { createAvatarSvg } from '../avatars.js';
import {
  ANSWER_TIME_OPTIONS,
  AVATARS,
  DEFAULT_ANSWER_TIME,
  DEFAULT_GUESS_TIME,
  GUESS_TIME_OPTIONS,
  MAX_PLAYERS,
  MAX_ROUNDS,
  MIN_PLAYERS,
  MIN_ROUNDS
} from '../constants.js';
import { updatePlayerAvatar } from '../firebase.js';
import { startGame, updateHostSettings } from '../host.js';
import { getLanguageMeta, normalizeLanguage, t } from '../i18n.js';
import { playJoin, playPop } from '../sound.js';
import { getMe, isHost, leaveRoomLocal, savePlayerProfile, state } from '../state.js';
import {
  clearNode,
  createLanguageToggle,
  createPlayerTag,
  el,
  showQrModal,
  showToast
} from '../ui.js';

export function mountLobbyView(container) {
  clearNode(container);

  const knownPlayerIds = new Set(state.players.map((p) => p.uid));
  let starting = false;
  let updatingAvatar = false;
  let destroyed = false;

  const getInviteUrl = () =>
    `${window.location.origin}${window.location.pathname}#${state.roomCode}`;

  const tilesRow = el('div', {
    className: 'code-tiles',
    'aria-label': t('lobby.roomCodeAria', { code: state.roomCode })
  });
  for (const ch of (state.roomCode || '----')) {
    tilesRow.appendChild(el('span', { className: 'code-tile' }, ch));
  }

  const copyBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn--cyan btn--sm',
      onClick: async () => {
        playPop();
        const url = getInviteUrl();
        try {
          if (navigator.share) {
            await navigator.share({
              title: t('app.brand'),
              text: t('lobby.shareText', { code: state.roomCode }),
              url
            });
            return;
          }
          await navigator.clipboard.writeText(url);
          showToast(t('lobby.inviteCopied'), 'success');
        } catch {
          showToast(t('lobby.shareFallback', { code: state.roomCode }), 'info');
        }
      }
    },
    t('lobby.copyInvite')
  );

  const qrBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn--yellow btn--sm',
      onClick: () => {
        playPop();
        showQrModal({ url: getInviteUrl(), code: state.roomCode });
      }
    },
    t('lobby.shareQr')
  );

  const playerCountBadge = el('span', { className: 'count-pill' }, `0 / ${MAX_PLAYERS}`);
  const rosterList = el('ul', { className: 'roster-list', 'aria-label': t('lobby.playersAria') });
  const avatarGrid = el('div', {
    className: 'avatar-grid',
    role: 'radiogroup',
    'aria-label': t('lobby.avatarAria')
  });

  const settingsMount = el('div', { className: 'settings-mount' });
  const startStatus = el('p', { className: 'muted-note' });

  const startBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn--lg btn--lime btn--full',
      onClick: async () => {
        if (starting) return;
        starting = true;
        startBtn.disabled = true;
        startBtn.textContent = t('lobby.starting');
        try {
          playPop();
          const ok = await startGame();
          if (!ok) {
            starting = false;
            render();
          }
        } catch (err) {
          showToast(err?.message || t('lobby.startErr'), 'error');
          starting = false;
          render();
        }
      }
    },
    t('lobby.startBtn')
  );

  const leaveBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn--danger btn--leave',
      onClick: () => {
        playPop();
        leaveRoomLocal();
      }
    },
    t('lobby.leaveRoom')
  );

  const codeShowcase = el(
    'div',
    { className: 'panel panel--center code-showcase hidden' },
    el('div', { className: 'eyebrow' }, t('lobby.roomCode')),
    tilesRow,
    el('div', { className: 'code-showcase__actions' }, copyBtn, qrBtn)
  );

  const root = el(
    'section',
    { className: 'view-enter stack stack--md' },
    codeShowcase,
    el(
      'div',
      { className: 'panel stack stack--sm' },
      el(
        'div',
        { className: 'panel-header' },
        el('h2', { className: 'section-title' }, t('lobby.playersTitle')),
        playerCountBadge
      ),
      rosterList
    ),
    el(
      'div',
      { className: 'panel stack stack--sm' },
      el('h2', { className: 'section-title' }, t('lobby.pickAvatar')),
      avatarGrid
    ),
    settingsMount,
    el('div', { className: 'lobby-footer' }, leaveBtn)
  );

  container.appendChild(root);

  /**
   * Deterministic tie-breaker when two players happen to share an avatar:
   * the room host keeps it; otherwise the lexicographically smaller UID keeps it.
   */
  function resolveAvatarCollision(room) {
    if (destroyed || updatingAvatar || !room || room.phase !== 'lobby') return;
    const me = getMe();
    if (!me) return;

    const rivals = state.players.filter(
      (p) => p.uid !== state.uid && p.avatar === me.avatar
    );
    if (rivals.length === 0) return;

    const iMustYield = rivals.some((other) => {
      if (other.uid === room.host) return true;
      if (state.uid === room.host) return false;
      return other.uid < state.uid;
    });
    if (!iMustYield) return;

    const taken = new Set(state.players.map((p) => p.avatar));
    const freeAvatar = AVATARS.find((av) => !taken.has(av.id));
    if (!freeAvatar) return;

    selectAvatar(freeAvatar.id, { silent: true });
  }

  async function selectAvatar(avatarId, { silent = false } = {}) {
    if (updatingAvatar || !state.roomCode || !state.uid) return;
    const me = getMe();
    if (!me || me.avatar === avatarId) return;

    updatingAvatar = true;
    try {
      await updatePlayerAvatar(state.roomCode, state.uid, avatarId);
      savePlayerProfile(me.name, avatarId);
      if (!silent) playPop();
    } catch (err) {
      if (!silent) {
        showToast(err?.message || t('lobby.avatarErr'), 'error');
      }
    } finally {
      updatingAvatar = false;
    }
  }

  function renderAvatarPicker() {
    clearNode(avatarGrid);
    const me = getMe();
    const myAvatar = me ? me.avatar : -1;

    const takenByOther = new Map();
    for (const p of state.players) {
      if (p.uid !== state.uid && !takenByOther.has(p.avatar)) {
        takenByOther.set(p.avatar, p);
      }
    }

    for (const av of AVATARS) {
      const owner = takenByOther.get(av.id) || null;
      const isMine = av.id === myAvatar;
      const isTaken = Boolean(owner);

      const ariaLabel = isTaken
        ? t('lobby.avatarTaken', { label: av.label, name: owner.name })
        : isMine
          ? t('lobby.avatarSelected', { label: av.label })
          : av.label;

      const btn = el(
        'button',
        {
          type: 'button',
          className: `avatar-choice ${isMine ? 'is-selected' : ''} ${isTaken ? 'is-taken' : ''}`,
          style: { '--player-color': av.color },
          role: 'radio',
          'aria-checked': String(isMine),
          'aria-disabled': String(isTaken),
          'aria-label': ariaLabel,
          title: ariaLabel,
          disabled: isTaken,
          onClick: () => {
            if (isTaken || isMine) return;
            selectAvatar(av.id);
          }
        },
        createAvatarSvg(av.id, 'avatar-svg avatar-svg--choice'),
        isTaken
          ? el('span', { className: 'avatar-choice__tag', 'aria-hidden': 'true' }, '🔒')
          : isMine
            ? el('span', { className: 'avatar-choice__tag avatar-choice__tag--you', 'aria-hidden': 'true' }, '✓')
            : null
      );

      avatarGrid.appendChild(btn);
    }
  }

  function renderSettings(room, hostFlag) {
    clearNode(settingsMount);
    const totalRounds = room.totalRounds || 5;
    const answerTime = room.settings?.answerTime || DEFAULT_ANSWER_TIME;
    const guessTime = room.settings?.guessTime || DEFAULT_GUESS_TIME;
    const langCode = normalizeLanguage(room.settings?.language);
    const langMeta = getLanguageMeta(langCode);

    if (!hostFlag) {
      settingsMount.appendChild(
        el(
          'div',
          { className: 'panel panel--center stack stack--sm' },
          el('p', { className: 'waiting-banner' }, t('lobby.waitingHost')),
          el(
            'div',
            { className: 'settings-summary' },
            el('span', { className: 'summary-chip' }, t('lobby.summaryRounds', { n: totalRounds })),
            el('span', { className: 'summary-chip' }, t('lobby.summaryAnswer', { s: answerTime })),
            el('span', { className: 'summary-chip' }, t('lobby.summaryGuess', { s: guessTime })),
            el('span', { className: 'summary-chip' }, `${langMeta.flag} ${langMeta.label}`)
          )
        )
      );
      return;
    }

    const roundsSelect = el('select', {
      id: 'setting-rounds',
      className: 'select',
      onChange: () => {
        playPop();
        updateHostSettings({ totalRounds: Number(roundsSelect.value) }).catch(console.error);
      }
    });
    for (let r = MIN_ROUNDS; r <= MAX_ROUNDS; r++) {
      const opt = el('option', { value: r, selected: r === totalRounds }, t('lobby.roundsOption', { n: r }));
      roundsSelect.appendChild(opt);
    }

    const answerSelect = el('select', {
      id: 'setting-answer-time',
      className: 'select',
      onChange: () => {
        playPop();
        updateHostSettings({ answerTime: Number(answerSelect.value) }).catch(console.error);
      }
    });
    for (const sec of ANSWER_TIME_OPTIONS) {
      answerSelect.appendChild(el('option', { value: sec, selected: sec === answerTime }, `${sec}s`));
    }

    const guessSelect = el('select', {
      id: 'setting-guess-time',
      className: 'select',
      onChange: () => {
        playPop();
        updateHostSettings({ guessTime: Number(guessSelect.value) }).catch(console.error);
      }
    });
    for (const sec of GUESS_TIME_OPTIONS) {
      guessSelect.appendChild(el('option', { value: sec, selected: sec === guessTime }, `${sec}s`));
    }

    const langControl = el(
      'div',
      { className: 'lang-field' },
      el('span', { className: 'field__label' }, t('lobby.language')),
      createLanguageToggle({
        value: langCode,
        ariaLabel: t('landing.languageAria'),
        onChange: (nextLang) => {
          playPop();
          updateHostSettings({ language: nextLang }).catch(console.error);
        }
      })
    );

    const playerCount = state.players.length;
    const canStart = playerCount >= MIN_PLAYERS && !starting;
    startBtn.disabled = !canStart;
    if (!starting) {
      startBtn.textContent = canStart
        ? t('lobby.startBtn')
        : t('lobby.needMore', { n: MIN_PLAYERS - playerCount });
    }
    startStatus.textContent =
      playerCount < MIN_PLAYERS
        ? t('lobby.needMoreDesc', { current: playerCount, min: MIN_PLAYERS })
        : t('lobby.readyDesc', { count: playerCount });

    settingsMount.appendChild(
      el(
        'div',
        { className: 'panel stack stack--md' },
        el('h2', { className: 'section-title' }, t('lobby.hostSettings')),
        el(
          'div',
          { className: 'settings-grid' },
          el('div', { className: 'field' }, el('label', { className: 'field__label', for: 'setting-rounds' }, t('lobby.rounds')), roundsSelect),
          el('div', { className: 'field' }, el('label', { className: 'field__label', for: 'setting-answer-time' }, t('lobby.answerTime')), answerSelect),
          el('div', { className: 'field' }, el('label', { className: 'field__label', for: 'setting-guess-time' }, t('lobby.guessTime')), guessSelect)
        ),
        startStatus,
        startBtn,
        langControl
      )
    );
  }

  function render() {
    const room = state.room;
    if (!room) return;

    const hostFlag = isHost();
    codeShowcase.classList.toggle('hidden', !hostFlag);

    resolveAvatarCollision(room);

    const count = state.players.length;
    playerCountBadge.textContent = `${count} / ${MAX_PLAYERS}`;

    renderAvatarPicker();

    clearNode(rosterList);
    for (const p of state.players) {
      const isNew = !knownPlayerIds.has(p.uid);
      if (isNew) {
        knownPlayerIds.add(p.uid);
        playJoin();
      }
      const li = el(
        'li',
        { className: `roster-item ${isNew ? 'pop-in' : ''}` },
        createPlayerTag(p, {
          isMe: p.uid === state.uid,
          isHost: p.uid === room.host,
          size: 'md'
        })
      );
      rosterList.appendChild(li);
    }

    renderSettings(room, hostFlag);
  }

  render();

  return {
    update: render,
    destroy() {
      destroyed = true;
    }
  };
}
