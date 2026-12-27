export const POINTS_PER_CORRECT_GUESS = 100;
export const LAST_ROUND_MULTIPLIER = 1.5;
export const MAX_SPEED_BONUS_PER_MATCH = 30;
export const SCORE_ROUNDING_UNIT = 10;
export const URGENCY_WARNING_SECONDS = 10;

export const AWARD_REVEAL_DELAY_MS = 2200;
export const AWARD_IDS = [
  'speed_demon',
  'master_of_mystery',
  'open_book',
  'usual_suspect',
  'mind_reader',
  'biggest_fan'
];
export const TRANSITION_ANIMATION_IDS = [
  'honorable_mentions_intro',
  'final_leaderboard_intro'
];
export const PREVIEW_ANIMATION_IDS = [
  'honorable_mentions_intro',
  ...AWARD_IDS,
  'final_leaderboard_intro'
];

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;

export const MIN_ROUNDS = 3;
export const MAX_ROUNDS = 10;
export const DEFAULT_ROUNDS = 5;

export const ANSWER_TIME_OPTIONS = [30, 45, 60, 90];
export const GUESS_TIME_OPTIONS = [30, 45, 60, 90];
export const DEFAULT_ANSWER_TIME = 60;
export const DEFAULT_GUESS_TIME = 60;

export const DEFAULT_LANGUAGE = 'it';
export const SUPPORTED_LANGUAGES = ['it', 'en'];

export const REVEAL_FLIP_DELAY_MS = 2000;
export const REVEAL_CARD_DURATION = 11;
export const SCOREBOARD_DURATION = 8;

export const HOST_HANDOVER_DELAY_MS = 20_000;

export const MAX_NAME_LENGTH = 16;
export const MAX_ANSWER_LENGTH = 140;
export const MAX_PROMPT_LENGTH = 180;

// Unambiguous uppercase letters (no I or O).
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 4;

export const STORAGE_KEYS = {
  LAST_ROOM: 'wwt_last_room',
  PLAYER_NAME: 'wwt_player_name',
  PLAYER_AVATAR: 'wwt_player_avatar',
  MUTED: 'wwt_muted',
  MUSIC_MUTED: 'wwt_music_muted'
};

export const AVATARS = [
  { id: 0,  label: 'Sprout',     color: '#dce858', text: '#160b2e' },
  { id: 1,  label: 'Moonbeak',   color: '#ffbd33', text: '#160b2e' },
  { id: 2,  label: 'Grumpnut',   color: '#f25c6b', text: '#160b2e' },
  { id: 3,  label: 'Smugloaf',   color: '#45d483', text: '#160b2e' },
  { id: 4,  label: 'Triclops',   color: '#9f66ff', text: '#160b2e' },
  { id: 5,  label: 'Tealears',   color: '#4ec9c0', text: '#160b2e' },
  { id: 6,  label: 'Cycloblock', color: '#8263ff', text: '#160b2e' },
  { id: 7,  label: 'Fangstone',  color: '#9ca5b8', text: '#160b2e' },
  { id: 8,  label: 'Dripdrop',   color: '#3d85ff', text: '#160b2e' },
  { id: 9,  label: 'Gloop',      color: '#ff69c7', text: '#160b2e' },
  { id: 10, label: 'Cactibud',   color: '#6fc73e', text: '#160b2e' },
  { id: 11, label: 'Starble',    color: '#ffd93d', text: '#160b2e' }
];

// Active avatars shown in the lobby picker (sized for 3–8 players).
// All 12 avatar definitions remain in AVATARS & js/avatars.js so they can be
// swapped in or expanded later if MAX_PLAYERS increases.
export const ACTIVE_AVATAR_IDS = [0, 1, 2, 3, 4, 5, 6, 7];
export const ACTIVE_AVATARS = ACTIVE_AVATAR_IDS.map((id) => AVATARS[id]);

export function getAvatar(index) {
  const safeIdx = Number.isInteger(index) && index >= 0 && index < AVATARS.length ? index : 0;
  return AVATARS[safeIdx];
}

export function normalizeRoomCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, ROOM_CODE_LENGTH);
}

export function timestampToMillis(ts) {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1e6);
  return null;
}

export function isFinalRound(round, totalRounds) {
  return (
    Number.isInteger(round) &&
    Number.isInteger(totalRounds) &&
    totalRounds > 0 &&
    round >= totalRounds
  );
}

export function getBasePointsForRound(round, totalRounds) {
  return isFinalRound(round, totalRounds)
    ? Math.round(POINTS_PER_CORRECT_GUESS * LAST_ROUND_MULTIPLIER)
    : POINTS_PER_CORRECT_GUESS;
}

/**
 * Custom prompt rounds occur every 3 rounds and on the last round,
 * never twice in a row (skipping round N-1 when a multiple of 3 collides with the last round).
 */
export function isCustomPromptRound(round, totalRounds) {
  if (
    !Number.isInteger(round) ||
    !Number.isInteger(totalRounds) ||
    round < 1 ||
    totalRounds < 1
  ) {
    return false;
  }
  if (round === totalRounds) return true;
  return round % 3 === 0 && round !== totalRounds - 1;
}
