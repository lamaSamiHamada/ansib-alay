import {
  ROLE_SCAMMER,
  ROLE_VICTIM,
  buildScammerBundle,
  buildVictimBundle,
  getCurrentRoundInfo,
  processRoundMessage,
  resolveMaxMessages,
  summarizeRound,
} from '../engine/twoPlayer.js';

/**
 * Pure protocol helpers for the online two-player mode.
 * Nothing in here imports React or PeerJS, so every function is testable in Node.
 *
 * Privacy model:
 *  - Host is always p1, guest is always p2.
 *  - The guest's device receives ONLY what `buildOnlineRoundSetup` / `buildStateSyncMessage`
 *    produce for it. When the guest is the scammer, the payload never carries victimFacts,
 *    sensitive flags, match patterns, whySensitive, victimTips or events.
 *  - The victim's device is the verifier: it holds the victim bundle (public card + hidden
 *    validation) and runs leak detection + direct-request warnings locally.
 *  - What travels back from the verifier to the scammer is `publicState` (no fact values and
 *    no leaked indexes — only a count) and, once the round is over, the full summary.
 */

export const ROOM_CODE_LENGTH = 6;
// No I or O so codes are easy to read aloud and type.
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_ID_PREFIX = 'ansib-alay-v1-';

export const MSG = {
  JOIN: 'join',
  REJOIN: 'rejoin',
  LOBBY: 'lobby',
  ROOM_FULL: 'room_full',
  ROUND_SETUP: 'round_setup',
  CHAT: 'chat',
  ROUND_SYNC: 'round_sync',
  RESULT: 'result',
  STATE_SYNC: 'state_sync',
};

export const MAX_NAME_LENGTH = 24;

/* ------------------------------------------------------------------ */
/* Room codes                                                         */
/* ------------------------------------------------------------------ */

export function generateRoomCode(rng = Math.random) {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const index = Math.min(
      ROOM_CODE_ALPHABET.length - 1,
      Math.max(0, Math.floor(rng() * ROOM_CODE_ALPHABET.length)),
    );
    code += ROOM_CODE_ALPHABET[index];
  }
  return code;
}

/** Uppercase, trim and drop spaces/dashes so "ab c-d1e" becomes "ABCD1E". */
export function normalizeRoomCode(input) {
  return String(input ?? '')
    .toUpperCase()
    .replace(/[\s\-_]+/g, '');
}

export function isValidRoomCode(code) {
  // Room codes only use ROOM_CODE_ALPHABET (no I or O), so reject those letters up front.
  return /^[A-HJ-NP-Z]{6}$/.test(normalizeRoomCode(code));
}

export function peerIdForRoom(code) {
  return `${ROOM_ID_PREFIX}${normalizeRoomCode(code)}`;
}

function stripControlChars(input) {
  let out = '';
  for (const ch of input) {
    const code = ch.codePointAt(0);
    out += code < 32 || code === 127 ? ' ' : ch;
  }
  return out;
}

export function sanitizeName(raw, fallback = '') {
  const clean = stripControlChars(String(raw ?? ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return clean || fallback;
}

/* ------------------------------------------------------------------ */
/* Public round state (safe to send to the scammer device)            */
/* ------------------------------------------------------------------ */

export function createInitialPublicState({ maxMessages, strictMode = true } = {}) {
  const limit = Number.isFinite(Number(maxMessages)) ? Number(maxMessages) : 12;
  return {
    messages: [],
    turn: ROLE_SCAMMER,
    warnings: 0,
    strictMode: strictMode !== false,
    maxMessages: limit,
    scammerMessagesLeft: limit,
    victimMessagesLeft: limit,
    leakedCount: 0,
    ended: false,
    endReason: null,
  };
}

/** Strip everything secret from a message: only the leak COUNT is exposed, never the values or indexes. */
export function toPublicMessage(message) {
  const pub = { id: message.id, role: message.role, text: message.text };
  if (message.role === ROLE_SCAMMER) {
    pub.warningRaised = !!message.warningRaised;
    if (message.warningRaised) pub.warningNumber = message.warningNumber;
    pub.directRequest = !!message.directRequest;
  } else {
    pub.leaked = Number(message.leaked) || 0;
  }
  return pub;
}

export function toPublicRoundState(state) {
  return {
    messages: (state.messages || []).map(toPublicMessage),
    turn: state.turn,
    warnings: state.warnings,
    strictMode: state.strictMode !== false,
    maxMessages: state.maxMessages,
    scammerMessagesLeft: state.scammerMessagesLeft,
    victimMessagesLeft: state.victimMessagesLeft,
    leakedCount: (state.leaked || []).length,
    ended: !!state.ended,
    endReason: state.endReason || null,
  };
}

/* ------------------------------------------------------------------ */
/* Verification (runs on the victim's device only)                    */
/* ------------------------------------------------------------------ */

/**
 * Apply a chat message on the victim's device (the verifier).
 * `scenario` must come from `scenarioFromVictimBundle(victimBundle)`.
 * Returns the new private state, its public projection and (only if the round just ended)
 * the reveal summary.
 */
export function applyVerifierMessage({ state, scenario, role, text }) {
  const res = processRoundMessage(state, scenario, role, text);
  if (!res.result.ok) return { ok: false, error: res.result.error };
  const publicState = toPublicRoundState(res.state);
  const summary = res.state.ended ? summarizeRound(scenario, res.state) : null;
  return {
    ok: true,
    state: res.state,
    result: res.result,
    publicState,
    summary,
  };
}

/* ------------------------------------------------------------------ */
/* Round setup: what the host keeps vs. what the guest receives       */
/* ------------------------------------------------------------------ */

/**
 * Decide the payloads for a new round. The host is always p1, the guest always p2.
 * Returns:
 *   roundInfo, hostRole, guestRole, maxMessages, strictMode, initialPublicState,
 *   hostBundle: { type: 'victim' | 'scammer', bundle }   // what may live on the host device
 *   guestMessage: the `round_setup` message to send to the guest device
 */
export function buildOnlineRoundSetup({ scenario, match, maxMessages }) {
  if (!scenario || !match) throw new Error('scenario and match are required');
  const roundInfo = getCurrentRoundInfo(match);
  const limit = resolveMaxMessages(scenario, maxMessages);
  const strictMode = match.strictMode !== false;
  const hostRole = roundInfo.victimId === 'p1' ? ROLE_VICTIM : ROLE_SCAMMER;
  const guestRole = hostRole === ROLE_VICTIM ? ROLE_SCAMMER : ROLE_VICTIM;
  const initialPublicState = createInitialPublicState({ maxMessages: limit, strictMode });

  const hostBundle = hostRole === ROLE_VICTIM
    ? { type: ROLE_VICTIM, bundle: buildVictimBundle(scenario, { maxMessages: limit }) }
    : { type: ROLE_SCAMMER, bundle: buildScammerBundle(scenario, { maxMessages: limit }) };

  const base = {
    type: MSG.ROUND_SETUP,
    roundInfo,
    match,
    maxMessages: limit,
    strictMode,
    initialPublicState,
  };

  // The guest gets the victim bundle only when the guest IS the victim.
  const guestMessage = guestRole === ROLE_VICTIM
    ? { ...base, role: ROLE_VICTIM, victimBundle: buildVictimBundle(scenario, { maxMessages: limit }) }
    : { ...base, role: ROLE_SCAMMER, scammerBundle: buildScammerBundle(scenario, { maxMessages: limit }) };

  return { roundInfo, hostRole, guestRole, maxMessages: limit, strictMode, initialPublicState, hostBundle, guestMessage };
}

/**
 * Snapshot sent to a rejoining guest so it can resume on the right screen.
 * `round.guestSetup` is exactly the guest-scoped `round_setup` message created earlier.
 */
export function buildStateSyncMessage({ phase, config, match, round, summary }) {
  if (phase === 'round' && round) {
    return {
      type: MSG.STATE_SYNC,
      phase: 'round',
      match,
      roundSetup: round.guestSetup,
      publicState: round.publicState,
    };
  }
  if (phase === 'summary' && match && summary) {
    return { type: MSG.STATE_SYNC, phase: 'summary', match, summary };
  }
  if (phase === 'result' && match) {
    return { type: MSG.STATE_SYNC, phase: 'result', match };
  }
  if (phase === 'pick') {
    if (match && match.rounds?.length > 0 && summary) {
      return { type: MSG.STATE_SYNC, phase: 'summary', match, summary };
    }
    return { type: MSG.STATE_SYNC, phase: 'lobby', config };
  }
  return { type: MSG.STATE_SYNC, phase: 'lobby', config };
}

/** Shuffle a copy (used for the victim's card order; the card has no sensitive markers). */
export function shuffledCopy(list, rng = Math.random) {
  const copy = [...(list || [])];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Public lobby config shared with the guest (names, rule options). */
export function lobbyConfig({ hostName, guestName, config }) {
  return {
    hostName: sanitizeName(hostName),
    guestName: sanitizeName(guestName),
    roundsPerPlayer: config?.roundsPerPlayer,
    startScammerId: config?.startScammerId,
    strictMode: config?.strictMode !== false,
  };
}
