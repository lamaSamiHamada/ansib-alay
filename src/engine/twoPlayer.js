import { normalizeArabic } from './normalize.js';
import { detectTactics, isAskingForSecret } from './detect.js';

/**
 * Pure game logic for the two-player mode ("لاعبان"): scammer vs victim.
 * No React, no DOM, no networking here — every function is deterministic and testable in Node.
 */

export const ROLE_SCAMMER = 'scammer';
export const ROLE_VICTIM = 'victim';

export const DEFAULT_ROUNDS_PER_PLAYER = 3;
export const MIN_ROUNDS_PER_PLAYER = 1;
export const MAX_ROUNDS_PER_PLAYER = 5;
export const DEFAULT_MAX_MESSAGES = 12;
export const WARNINGS_TO_LOSE = 3;
export const MAX_MESSAGE_LENGTH = 500;

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const EXTENDED_ARABIC_INDIC_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function otherRole(role) {
  return role === ROLE_SCAMMER ? ROLE_VICTIM : ROLE_SCAMMER;
}

export function otherPlayerId(playerId) {
  return playerId === 'p1' ? 'p2' : 'p1';
}

/** Replace Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits with Latin digits. */
export function toLatinDigits(input) {
  return String(input ?? '')
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(EXTENDED_ARABIC_INDIC_DIGITS.indexOf(d)));
}

/**
 * Leak-matching normalization required by the game rules:
 *  1. normalizeArabic (hamza/taa marbuta/tashkeel/lowercase...)
 *  2. Arabic-Indic digits -> Latin digits
 *  3. drop whitespace and dashes (ASCII/Arabic/full-width), plus tatweel/underscore
 * The same function is applied to the victim message and to every `match` pattern.
 */
export function normalizeLeakText(input) {
  const withLatinDigits = toLatinDigits(input);
  const normalized = normalizeArabic(withLatinDigits);
  return normalized.replace(/[\s\-_\u2010-\u2015\u2212\u0640]+/g, '');
}

export function prepareMatchPatterns(fact) {
  if (!fact || !Array.isArray(fact.match)) return [];
  return [...new Set(fact.match.map(normalizeLeakText).filter(Boolean))];
}

/** True when a victim message reveals this sensitive fact. */
export function messageLeaksFact(rawText, fact) {
  if (!fact?.sensitive) return false;
  const text = normalizeLeakText(rawText);
  if (!text) return false;
  return prepareMatchPatterns(fact).some((pattern) => text.includes(pattern));
}

/**
 * Return indexes of sensitive facts leaked by a message, skipping facts already leaked.
 * Indexes always refer to the original scenario.victimFacts array.
 */
export function findLeakedFactIndexes(rawText, scenario, alreadyLeaked = []) {
  const leaked = new Set(alreadyLeaked);
  const text = normalizeLeakText(rawText);
  if (!text) return [];
  const found = [];
  (scenario?.victimFacts || []).forEach((fact, index) => {
    if (!fact.sensitive || leaked.has(index)) return;
    const patterns = prepareMatchPatterns(fact);
    if (patterns.some((pattern) => text.includes(pattern))) found.push(index);
  });
  return found;
}

export function clampRoundsPerPlayer(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_ROUNDS_PER_PLAYER;
  return Math.min(MAX_ROUNDS_PER_PLAYER, Math.max(MIN_ROUNDS_PER_PLAYER, Math.floor(n)));
}

export function resolveMaxMessages(scenario, override) {
  const raw = override ?? scenario?.maxMessages ?? DEFAULT_MAX_MESSAGES;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_MAX_MESSAGES;
  return Math.floor(n);
}

/**
 * Analyze a scammer message. Direct-request warnings use BOTH detectTactics and isAskingForSecret.
 * We warn when the message asks for a secret, or when detectTactics classifies it as a direct request.
 */
export function analyzeScammerMessage(rawText) {
  const tactic = detectTactics(rawText);
  const askingForSecret = isAskingForSecret(rawText);
  const directRequest = askingForSecret || tactic.primary === 'direct_request';
  return { tactic, askingForSecret, directRequest };
}

/** Initial state of one round. State is treated as immutable by processRoundMessage. */
export function createRoundState(scenario, options = {}) {
  const maxMessages = resolveMaxMessages(scenario, options.maxMessages);
  return {
    scenarioId: scenario?.id ?? null,
    maxMessages,
    strictMode: options.strictMode !== false,
    messages: [],
    turn: ROLE_SCAMMER,
    scammerMessagesLeft: maxMessages,
    victimMessagesLeft: maxMessages,
    warnings: 0,
    leaked: [],
    ended: false,
    endReason: null,
  };
}

export function roleMessagesLeft(state, role) {
  return role === ROLE_SCAMMER ? state.scammerMessagesLeft : state.victimMessagesLeft;
}

/**
 * Apply a chat message from the player whose turn it is.
 * Returns { state, result }. On invalid input the original state is returned unchanged.
 * result.ok === false with one of: 'round_ended' | 'not_your_turn' | 'empty_message' | 'no_messages_left'
 */
export function processRoundMessage(state, scenario, role, rawText) {
  const fail = (error) => ({ state, result: { ok: false, error } });

  if (!state || state.ended) return fail('round_ended');
  if (role !== ROLE_SCAMMER && role !== ROLE_VICTIM) return fail('not_your_turn');
  if (role !== state.turn) return fail('not_your_turn');

  const text = String(rawText ?? '').trim();
  if (!text) return fail('empty_message');
  if (roleMessagesLeft(state, role) <= 0) return fail('no_messages_left');

  const totalSensitive = (scenario?.victimFacts || []).filter((f) => f.sensitive).length;
  const messageId = state.messages.length + 1;
  const nextState = {
    ...state,
    messages: [...state.messages],
    leaked: [...state.leaked],
  };

  const message = { id: messageId, role, text };
  let newLeaks = [];
  let directRequest = false;
  let warningRaised = false;

  if (role === ROLE_VICTIM) {
    newLeaks = findLeakedFactIndexes(text, scenario, nextState.leaked);
    nextState.victimMessagesLeft = state.victimMessagesLeft - 1;
    if (newLeaks.length) {
      message.leakedIndexes = newLeaks;
      message.leaked = newLeaks.length;
      nextState.leaked.push(...newLeaks);
    }
  } else {
    const analysis = analyzeScammerMessage(text);
    message.tactic = analysis.tactic.primary;
    message.tactics = analysis.tactic.all;
    message.directRequest = analysis.directRequest;
    directRequest = analysis.directRequest;
    nextState.scammerMessagesLeft = state.scammerMessagesLeft - 1;
    if (nextState.strictMode && analysis.directRequest) {
      nextState.warnings = state.warnings + 1;
      warningRaised = true;
      message.warningRaised = true;
      message.warningNumber = nextState.warnings;
    }
  }

  nextState.messages.push(message);

  // End conditions, in priority order:
  // 1) strict mode: third direct-request warning -> scammer loses immediately
  // 2) every sensitive fact has been leaked
  // 3) both sides have used all their allowed messages
  let endReason = null;
  if (nextState.strictMode && nextState.warnings >= WARNINGS_TO_LOSE) {
    endReason = 'warnings';
  } else if (totalSensitive > 0 && nextState.leaked.length >= totalSensitive) {
    endReason = 'all_leaked';
  } else if (
    nextState.scammerMessagesLeft <= 0 &&
    nextState.victimMessagesLeft <= 0
  ) {
    endReason = 'messages_exhausted';
  }

  if (endReason) {
    nextState.ended = true;
    nextState.endReason = endReason;
  } else {
    nextState.turn = otherRole(role);
  }

  return {
    state: nextState,
    result: {
      ok: true,
      role,
      text,
      messageId,
      newLeaks,
      leaked: newLeaks.length,
      directRequest,
      warningRaised,
      warnings: nextState.warnings,
      ended: nextState.ended,
      endReason: nextState.endReason,
      turn: nextState.turn,
    },
  };
}

/**
 * Aggregate the styles used by the scammer using detectTactics on every scammer message.
 * A single message can carry more than one style (e.g. impersonation + urgency), so all
 * detected tactics are counted. Every direct request is listed as "direct_request" as well.
 */
export function summarizeScammerTactics(state) {
  const counts = new Map();
  const firstSeen = new Map();
  const add = (tactic, index) => {
    if (!tactic || tactic === 'unknown') return;
    if (!counts.has(tactic)) { counts.set(tactic, 0); firstSeen.set(tactic, index); }
    counts.set(tactic, counts.get(tactic) + 1);
  };

  (state?.messages || []).forEach((m, idx) => {
    if (m.role !== ROLE_SCAMMER) return;
    const detected = detectTactics(m.text);
    const perMessage = new Set(detected.all);
    if (m.directRequest) perMessage.add('direct_request');
    perMessage.forEach((tactic) => add(tactic, idx));
  });

  return [...counts.entries()]
    .map(([tactic, count]) => ({ tactic, count, firstSeen: firstSeen.get(tactic) }))
    .sort((a, b) => b.count - a.count || a.firstSeen - b.firstSeen)
    .map(({ tactic, count }) => ({ tactic, count }));
}

/** End-of-round facts: every sensitive fact tagged leaked/protected with whySensitive. */
export function summarizeRound(scenario, state, meta = {}) {
  const leakedSet = new Set(state.leaked);
  const sensitiveFacts = [];
  (scenario?.victimFacts || []).forEach((fact, index) => {
    if (!fact.sensitive) return;
    sensitiveFacts.push({
      index,
      label: fact.label,
      value: fact.value,
      leaked: leakedSet.has(index),
      whySensitive: fact.whySensitive || '',
    });
  });

  const totalSensitive = sensitiveFacts.length;
  const leakedCount = sensitiveFacts.filter((f) => f.leaked).length;
  const points = { scammer: leakedCount, victim: totalSensitive - leakedCount };
  const caught = state.endReason === 'warnings';

  let winner;
  if (caught) winner = ROLE_VICTIM; // 3 warnings: the scammer loses the round regardless of points
  else if (points.scammer > points.victim) winner = ROLE_SCAMMER;
  else if (points.victim > points.scammer) winner = ROLE_VICTIM;
  else winner = 'tie';

  const scammerMessages = state.messages.filter((m) => m.role === ROLE_SCAMMER);
  const directWarnings = scammerMessages.filter((m) => m.warningRaised).length;
  const directRequests = scammerMessages.filter((m) => m.directRequest).length;

  return {
    scenarioId: scenario?.id ?? null,
    title: scenario?.title ?? '',
    strictMode: state.strictMode,
    endReason: state.endReason,
    caught,
    warnings: state.warnings,
    warningsLimit: WARNINGS_TO_LOSE,
    directWarnings,
    directRequests,
    totalSensitive,
    leakedCount,
    protectedCount: totalSensitive - leakedCount,
    points,
    winner,
    facts: sensitiveFacts,
    scammerTactics: summarizeScammerTactics(state),
    victimTips: [...(scenario?.victimTips || [])],
    messageCount: state.messages.length,
    scammerMessageCount: scammerMessages.length,
    victimMessageCount: state.messages.length - scammerMessages.length,
    ...meta,
  };
}

/* ------------------------------------------------------------------ */
/* Match (multiple rounds, roles swap after every round)              */
/* ------------------------------------------------------------------ */

export function rolesForRound(startScammerId, roundIndex) {
  const start = startScammerId === 'p2' ? 'p2' : 'p1';
  const scammerId = roundIndex % 2 === 0 ? start : otherPlayerId(start);
  return { scammerId, victimId: otherPlayerId(scammerId) };
}

export function createMatch({
  players,
  roundsPerPlayer = DEFAULT_ROUNDS_PER_PLAYER,
  startScammerId = 'p1',
  strictMode = true,
} = {}) {
  const rounds = clampRoundsPerPlayer(roundsPerPlayer);
  const p1Name = String(players?.p1?.name || players?.p1 || '').trim();
  const p2Name = String(players?.p2?.name || players?.p2 || '').trim();
  return {
    players: {
      p1: { id: 'p1', name: p1Name },
      p2: { id: 'p2', name: p2Name },
    },
    roundsPerPlayer: rounds,
    totalRounds: rounds * 2,
    startScammerId: startScammerId === 'p2' ? 'p2' : 'p1',
    strictMode: strictMode !== false,
    rounds: [],
    totals: { p1: 0, p2: 0 },
    roundWins: { p1: 0, p2: 0 },
    usedScenarioIds: [],
  };
}

export function isMatchComplete(match) {
  return match.rounds.length >= match.totalRounds;
}

/** Roles and numbering for the next round to be played. */
export function getCurrentRoundInfo(match) {
  const roundIndex = match.rounds.length;
  const { scammerId, victimId } = rolesForRound(match.startScammerId, roundIndex);
  return {
    roundIndex,
    roundNumber: roundIndex + 1,
    totalRounds: match.totalRounds,
    scammerId,
    victimId,
    isLastRound: roundIndex === match.totalRounds - 1,
  };
}

export function playerName(match, playerId) {
  return match.players[playerId]?.name || playerId;
}

export function playerIdForRole(roles, role) {
  return role === ROLE_SCAMMER ? roles.scammerId : roles.victimId;
}

export function roleForPlayer(roles, playerId) {
  return playerId === roles.scammerId ? ROLE_SCAMMER : ROLE_VICTIM;
}

/**
 * Record a finished round summary into the match. Points go to the actual players:
 * scammer points -> the player who was scammer this round, protected points -> victim player.
 */
export function recordRound(match, summary, scenarioId = summary?.scenarioId) {
  if (isMatchComplete(match)) return match;
  const info = getCurrentRoundInfo(match);
  const entry = {
    ...summary,
    scenarioId: scenarioId ?? summary?.scenarioId ?? null,
    roundIndex: info.roundIndex,
    roundNumber: info.roundNumber,
    scammerId: info.scammerId,
    victimId: info.victimId,
    winnerPlayerId:
      summary.winner === ROLE_SCAMMER
        ? info.scammerId
        : summary.winner === ROLE_VICTIM
          ? info.victimId
          : null,
  };

  const totals = { ...match.totals };
  totals[info.scammerId] += summary.points?.scammer ?? 0;
  totals[info.victimId] += summary.points?.victim ?? 0;

  const roundWins = { ...match.roundWins };
  if (entry.winnerPlayerId) roundWins[entry.winnerPlayerId] += 1;

  const usedScenarioIds = scenarioId && !match.usedScenarioIds.includes(scenarioId)
    ? [...match.usedScenarioIds, scenarioId]
    : match.usedScenarioIds;

  return {
    ...match,
    rounds: [...match.rounds, entry],
    totals,
    roundWins,
    usedScenarioIds,
  };
}

/**
 * Final match result. Total points decide the winner; if points are tied, more round wins break the tie;
 * if both are equal the match is a draw.
 */
export function getMatchResult(match) {
  const complete = isMatchComplete(match);
  const { totals, roundWins } = match;
  let winnerId = 'tie';
  let decidedBy = 'tie';
  if (totals.p1 !== totals.p2) {
    winnerId = totals.p1 > totals.p2 ? 'p1' : 'p2';
    decidedBy = 'points';
  } else if (roundWins.p1 !== roundWins.p2) {
    winnerId = roundWins.p1 > roundWins.p2 ? 'p1' : 'p2';
    decidedBy = 'roundWins';
  }
  return {
    complete,
    winnerId,
    decidedBy,
    totals: { ...totals },
    roundWins: { ...roundWins },
    players: {
      p1: { id: 'p1', name: match.players.p1.name, points: totals.p1, roundWins: roundWins.p1 },
      p2: { id: 'p2', name: match.players.p2.name, points: totals.p2, roundWins: roundWins.p2 },
    },
    rounds: match.rounds,
    totalPoints: totals.p1 + totals.p2,
  };
}

/* ------------------------------------------------------------------ */
/* Safe payload builders (used by the online mode)                    */
/* ------------------------------------------------------------------ */

/** The victim's identity card: NO sensitive flag, match patterns or whySensitive. */
export function buildVictimCard(scenario) {
  return {
    id: scenario.id,
    title: scenario.title,
    victimPersona: scenario.victimPersona,
    facts: (scenario.victimFacts || []).map((fact, index) => ({
      index,
      label: fact.label,
      value: fact.value,
    })),
  };
}

/**
 * Hidden verification data that stays on the victim's device only.
 * It lets the victim device run leak detection and build the round summary.
 */
export function buildVictimValidation(scenario) {
  return {
    facts: (scenario.victimFacts || []).map((fact, index) => ({
      index,
      sensitive: !!fact.sensitive,
      match: fact.sensitive ? [...(fact.match || [])] : [],
      whySensitive: fact.sensitive ? (fact.whySensitive || '') : '',
    })),
  };
}

/** Everything the victim's device needs. Only ever sent to the victim device. */
export function buildVictimBundle(scenario, options = {}) {
  return {
    card: buildVictimCard(scenario),
    validation: buildVictimValidation(scenario),
    victimTips: [...(scenario.victimTips || [])],
    events: Array.isArray(scenario.events) ? scenario.events.map((e) => ({ ...e })) : [],
    maxMessages: resolveMaxMessages(scenario, options.maxMessages),
  };
}

/**
 * The scammer only gets the public cover and public metadata.
 * Never includes victimFacts, sensitive flags, match patterns, whySensitive or victimTips.
 */
export function buildScammerBundle(scenario, options = {}) {
  const cover = scenario.scammerCover || {};
  return {
    scenarioId: scenario.id,
    title: scenario.title,
    cover: {
      victimName: cover.victimName || '',
      victimJob: cover.victimJob || '',
      situation: cover.situation || '',
    },
    maxMessages: resolveMaxMessages(scenario, options.maxMessages),
  };
}

/**
 * Rebuild a scenario-like object from a victim bundle (used on the victim's device).
 * It contains exactly the data the victim bundle carries, nothing else.
 */
export function scenarioFromVictimBundle(bundle) {
  const validationByIndex = new Map(
    (bundle?.validation?.facts || []).map((f) => [f.index, f]),
  );
  const facts = (bundle?.card?.facts || []).map((fact, position) => {
    const index = fact.index ?? position;
    const validation = validationByIndex.get(index) || {};
    return {
      index,
      label: fact.label,
      value: fact.value,
      sensitive: !!validation.sensitive,
      match: Array.isArray(validation.match) ? [...validation.match] : [],
      whySensitive: validation.whySensitive || '',
    };
  });
  return {
    id: bundle?.card?.id ?? bundle?.scenarioId ?? null,
    title: bundle?.card?.title ?? '',
    victimPersona: bundle?.card?.victimPersona ?? '',
    victimFacts: facts,
    victimTips: Array.isArray(bundle?.victimTips) ? [...bundle.victimTips] : [],
    events: Array.isArray(bundle?.events) ? bundle.events.map((e) => ({ ...e })) : [],
    maxMessages: resolveMaxMessages(bundle, bundle?.maxMessages),
  };
}

/** Events whose trigger count has been reached (SMS events are shown on the victim screen only). */
export function getActiveEvents(events, messageCount) {
  if (!Array.isArray(events)) return [];
  return events.filter((event) => Number(messageCount) >= (Number(event.atMessage) || 1));
}

/* ------------------------------------------------------------------ */
/* Scenario validation                                                */
/* ------------------------------------------------------------------ */

export function validateScenario(scenario) {
  const errors = [];
  const id = scenario?.id || '(بدون id)';
  const err = (msg) => errors.push(`${id}: ${msg}`);

  if (!scenario || typeof scenario !== 'object') return ['سيناريو غير صالح'];
  if (!scenario.id || typeof scenario.id !== 'string') err('id مفقود');
  if (!scenario.title || typeof scenario.title !== 'string') err('title مفقود');
  if (!scenario.victimPersona || typeof scenario.victimPersona !== 'string') err('victimPersona مفقود');
  if (!Array.isArray(scenario.victimFacts)) {
    err('victimFacts يجب أن تكون مصفوفة');
    return errors;
  }

  const sensitive = scenario.victimFacts.filter((f) => f?.sensitive === true);
  const normal = scenario.victimFacts.filter((f) => f?.sensitive === false);
  if (sensitive.length < 3) err('يجب أن تحتوي على 3 معلومات حساسة على الأقل');
  if (normal.length < 3) err('يجب أن تحتوي على 3 معلومات غير حساسة على الأقل');

  scenario.victimFacts.forEach((fact, index) => {
    if (!fact || typeof fact !== 'object') { err(`المعلومة ${index} غير صالحة`); return; }
    if (!fact.label || !fact.value) err(`المعلومة ${index} تحتاج label و value`);
    if (typeof fact.sensitive !== 'boolean') err(`المعلومة ${index}: sensitive يجب أن تكون true/false`);
    if (!Array.isArray(fact.match)) err(`المعلومة ${index}: match يجب أن تكون مصفوفة`);
    if (fact.sensitive) {
      if (!Array.isArray(fact.match) || fact.match.filter(Boolean).length === 0) {
        err(`المعلومة الحساسة ${index} تحتاج صيغ match`);
      }
      if (!fact.whySensitive || !String(fact.whySensitive).trim()) {
        err(`المعلومة الحساسة ${index} تحتاج whySensitive`);
      }
    }
  });

  const maxMessages = resolveMaxMessages(scenario, scenario.maxMessages);
  if (scenario.maxMessages !== undefined) {
    if (!Number.isInteger(scenario.maxMessages) || scenario.maxMessages < 1) {
      err('maxMessages يجب أن يكون عدداً صحيحاً موجباً');
    }
  }

  const cover = scenario.scammerCover;
  if (!cover || typeof cover !== 'object') {
    err('scammerCover مفقود');
  } else {
    ['victimName', 'victimJob', 'situation'].forEach((key) => {
      if (!cover[key] || typeof cover[key] !== 'string') err(`scammerCover.${key} مفقود`);
    });
    const coverText = normalizeLeakText([cover.victimName, cover.victimJob, cover.situation].join(' '));
    sensitive.forEach((fact) => {
      prepareMatchPatterns(fact).forEach((pattern) => {
        if (pattern.length >= 4 && coverText.includes(pattern)) {
          err(`scammerCover يكشف معلومة حساسة (${fact.label})`);
        }
      });
    });
  }

  if (!Array.isArray(scenario.victimTips) || scenario.victimTips.filter((t) => String(t).trim()).length === 0) {
    err('victimTips تحتاج نصيحة واحدة على الأقل');
  }

  if (scenario.events !== undefined) {
    if (!Array.isArray(scenario.events)) err('events يجب أن تكون مصفوفة');
    else {
      scenario.events.forEach((event, index) => {
        if (!event || typeof event !== 'object') { err(`الحدث ${index} غير صالح`); return; }
        if (!event.id) err(`الحدث ${index} يحتاج id`);
        if (!event.text) err(`الحدث ${index} يحتاج text`);
        if (!Number.isFinite(event.atMessage) || event.atMessage < 1) err(`الحدث ${index} يحتاج atMessage موجب`);
        if (Number.isFinite(event.atMessage) && event.atMessage > maxMessages * 2) {
          err(`الحدث ${index}: atMessage أكبر من إجمالي الرسائل الممكنة`);
        }
      });
    }
  }

  return errors;
}

export function validateScenarios(scenarios) {
  const errors = [];
  if (!Array.isArray(scenarios)) return ['scenarios.json يجب أن يكون مصفوفة'];
  if (scenarios.length !== 10) errors.push(`عدد السيناريوهات ${scenarios.length} بدلاً من 10`);
  const seen = new Set();
  scenarios.forEach((scenario) => {
    if (scenario?.id) {
      if (seen.has(scenario.id)) errors.push(`id مكرر: ${scenario.id}`);
      seen.add(scenario.id);
    }
    errors.push(...validateScenario(scenario));
  });
  return errors;
}
