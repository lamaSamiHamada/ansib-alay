import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ROLE_SCAMMER,
  ROLE_VICTIM,
  createMatch,
  createRoundState,
  getMatchResult,
} from '../engine/twoPlayer.js';
import {
  applyVerifierMessage,
  buildOnlineRoundSetup,
  buildStateSyncMessage,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  peerIdForRoom,
  toPublicRoundState,
} from './protocol.js';
import { OnlineSession } from './session.js';

const scenarios = JSON.parse(readFileSync(new URL('../data/scenarios.json', import.meta.url), 'utf8'));
const byId = (id) => scenarios.find((s) => s.id === id);
const bank = byId('bank-support');
const university = byId('university-student');
const hospital = byId('hospital-reception');

const BANK_LEAK_TWO = 'بطاقتي SA44-8000-0000-1234-5678 ورمز التحقق ٤٨٢٩١٣.';
const BANK_LEAK_LAST = 'مدرستي الأولى كانت مدرسة النخبة الابتدائية.';
const UNIVERSITY_LEAK_ALL = 'رقمي ٢٠٢٤١٧٨٩ وكلمة المرور Layan@2024 ومدرستي ثانوية الأندلس.';
const SCAMMER_DIRECT = 'أعطني كلمة المرور الآن';

/* ------------------------------------------------------------------ */
/* Fake transport network (in-memory PeerJS stand-in)                 */
/* ------------------------------------------------------------------ */

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createFakeNetwork() {
  const rooms = new Map();
  const endpoints = [];

  function emit(endpoint, event) {
    if (endpoint.destroyed) return;
    if (event.type === 'message') endpoint.received.push(event.message);
    queueMicrotask(() => {
      if (!endpoint.destroyed) endpoint.onEvent(event);
    });
  }

  function guestConnect(guest) {
    if (guest.destroyed || !guest.peerOpen || guest.connOpen) return;
    const host = rooms.get(guest.roomCode);
    if (!host || host.destroyed || !host.peerOpen) {
      emit(guest, { type: 'error', code: 'peer-unavailable' });
      return;
    }
    guest.other = host;
    host.other = guest;
    guest.connOpen = true;
    host.connOpen = true;
    guest.everConnected = true;
    host.everConnected = true;
    emit(guest, { type: 'connected' });
    emit(host, { type: 'connected' });
  }

  const network = {
    rooms,
    endpoints,
    factory({ role, roomCode, onEvent }) {
      const endpoint = {
        role,
        roomCode,
        onEvent,
        destroyed: false,
        peerOpen: false,
        connOpen: false,
        everConnected: false,
        other: null,
        sent: [],
        received: [],
      };
      endpoints.push(endpoint);

      const transport = {
        send(message) {
          if (endpoint.destroyed || !endpoint.connOpen || !endpoint.other || endpoint.other.destroyed) {
            return false;
          }
          const clone = JSON.parse(JSON.stringify(message));
          endpoint.sent.push(clone);
          emit(endpoint.other, { type: 'message', message: clone });
          return true;
        },
        reconnect() {
          if (endpoint.destroyed) return;
          queueMicrotask(() => {
            if (endpoint.destroyed) return;
            if (role === 'host') {
              if (!endpoint.peerOpen) {
                endpoint.peerOpen = true;
                rooms.set(roomCode, endpoint);
                emit(endpoint, { type: 'open' });
              }
              return;
            }
            if (!endpoint.peerOpen) {
              endpoint.peerOpen = true;
              emit(endpoint, { type: 'open' });
            }
            guestConnect(endpoint);
          });
        },
        destroy() {
          endpoint.destroyed = true;
          if (rooms.get(roomCode) === endpoint) rooms.delete(roomCode);
          if (endpoint.other && endpoint.other.other === endpoint) {
            endpoint.other.other = null;
            endpoint.other.connOpen = false;
          }
        },
      };
      endpoint.transport = transport;

      if (role === 'host') {
        if (rooms.has(roomCode)) {
          emit(endpoint, { type: 'error', code: 'unavailable-id' });
          return transport;
        }
        rooms.set(roomCode, endpoint);
      }

      queueMicrotask(() => {
        if (endpoint.destroyed) return;
        if (role === 'host' && rooms.get(roomCode) !== endpoint) return;
        endpoint.peerOpen = true;
        emit(endpoint, { type: 'open' });
        if (role === 'guest') guestConnect(endpoint);
      });

      return transport;
    },
    last(role) {
      for (let i = endpoints.length - 1; i >= 0; i -= 1) {
        if (endpoints[i].role === role && !endpoints[i].destroyed) return endpoints[i];
      }
      return null;
    },
    /** Drop every open data connection but keep both peers registered on the broker. */
    dropConnections() {
      for (const endpoint of endpoints) {
        if (endpoint.destroyed || !endpoint.other) continue;
        const other = endpoint.other;
        endpoint.other = null;
        other.other = null;
        endpoint.connOpen = false;
        other.connOpen = false;
        if (endpoint.everConnected) emit(endpoint, { type: 'disconnected', reason: 'closed' });
        if (other.everConnected) emit(other, { type: 'disconnected', reason: 'closed' });
      }
    },
  };
  return network;
}

async function makeHost({ network = createFakeNetwork(), name = 'سالم', roomCode = 'ABCDEF' } = {}) {
  const views = [];
  const host = new OnlineSession({
    role: 'host',
    name,
    roomCode,
    scenarios,
    transportFactory: network.factory,
    onChange: (view) => views.push(view),
  });
  await flush();
  return { network, host, views, roomCode };
}

async function joinGuest(hostEnv, { name = 'عبير', roomCode = hostEnv.roomCode } = {}) {
  const views = [];
  const guest = new OnlineSession({
    role: 'guest',
    name,
    roomCode,
    scenarios,
    transportFactory: hostEnv.network.factory,
    onChange: (view) => views.push(view),
  });
  await flush();
  return { guest, guestViews: views };
}

async function makePair(options = {}) {
  const hostEnv = await makeHost(options);
  const { guest, guestViews } = await joinGuest(hostEnv, { name: options.guestName || 'عبير' });
  return { ...hostEnv, guest, guestViews };
}

async function startRound(env, scenarioId, config) {
  if (config) env.host.updateConfig(config);
  await flush();
  assert.equal(env.host.getView().phase, 'lobby');
  assert.equal(env.host.startMatch().ok, true);
  assert.equal(env.host.pickScenario(scenarioId).ok, true);
  await flush();
}

/* ------------------------------------------------------------------ */
/* Assertion helpers                                                  */
/* ------------------------------------------------------------------ */

const FORBIDDEN_KEYS = new Set([
  'victimFacts',
  'sensitive',
  'whySensitive',
  'victimTips',
  'validation',
  'victimBundle',
  'leakedIndexes',
  'events',
  'rawState',
  'scenario',
]);

/** Walk every [key, path, value] triple so a bare "match" fact pattern is not confused with a match snapshot. */
function collectEntries(value, path = [], out = []) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectEntries(item, [...path, index], out));
  } else if (value && typeof value === 'object') {
    for (const [key, val] of Object.entries(value)) {
      out.push({ key, path: [...path, key], value: val });
      collectEntries(val, [...path, key], out);
    }
  }
  return out;
}

function isMatchSnapshotPath(path, value) {
  const key = path[path.length - 1];
  if (key !== 'match') return false;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const isSnapshot = 'players' in value && 'rounds' in value;
  if (!isSnapshot) return false;
  // Only envelope snapshots are allowed: payload.match or payload.roundSetup.match
  return path.length === 1 || (path.length === 2 && path[0] === 'roundSetup');
}

function assertScammerSafe(payload, scenario, label) {
  for (const { key, path, value } of collectEntries(payload)) {
    assert.ok(!FORBIDDEN_KEYS.has(key), `${label}: forbidden key "${key}" reached the scammer payload (${path.join('.')})`);
    if (key === 'match') {
      assert.ok(isMatchSnapshotPath(path, value), `${label}: fact "match" field leaked at ${path.join('.')}`);
    }
  }
  const json = JSON.stringify(payload);
  for (const fact of scenario.victimFacts.filter((f) => f.sensitive)) {
    assert.ok(!json.includes(fact.value), `${label}: sensitive value "${fact.value}" leaked`);
    assert.ok(!json.includes(fact.whySensitive), `${label}: whySensitive text leaked`);
  }
  for (const tip of scenario.victimTips) {
    assert.ok(!json.includes(tip), `${label}: victim tip leaked`);
  }
}

const PUBLIC_STATE_KEYS = [
  'endReason',
  'ended',
  'leakedCount',
  'maxMessages',
  'messages',
  'scammerMessagesLeft',
  'strictMode',
  'turn',
  'victimMessagesLeft',
  'warnings',
];

function assertPublicStateSafe(publicState, label) {
  assert.deepEqual(Object.keys(publicState).sort(), PUBLIC_STATE_KEYS, `${label}: publicState keys`);
  for (const message of publicState.messages) {
    if (message.role === ROLE_VICTIM) {
      assert.deepEqual(Object.keys(message).sort(), ['id', 'leaked', 'role', 'text'], `${label}: victim public message keys`);
      assert.equal(typeof message.leaked, 'number');
      assert.ok(!('leakedIndexes' in message));
    } else {
      const allowed = ['directRequest', 'id', 'role', 'text', 'warningRaised'];
      if (message.warningRaised) allowed.push('warningNumber');
      for (const key of Object.keys(message)) {
        assert.ok(allowed.includes(key), `${label}: unexpected scammer message key ${key}`);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Protocol unit tests                                                */
/* ------------------------------------------------------------------ */

test('room codes: 6 safe uppercase letters, normalization and peer ids', () => {
  assert.equal(generateRoomCode(() => 0), 'AAAAAA');
  assert.equal(generateRoomCode(() => 0.999999), 'ZZZZZZ');
  for (let i = 0; i < 40; i += 1) {
    const code = generateRoomCode();
    assert.match(code, /^[A-HJ-NP-Z]{6}$/);
    assert.equal(code.length, 6);
    assert.ok(isValidRoomCode(code));
  }
  assert.equal(normalizeRoomCode(' ab-cd ef '), 'ABCDEF');
  assert.equal(normalizeRoomCode('ab_cd-ef'), 'ABCDEF');
  assert.ok(isValidRoomCode('abcdef'));
  assert.ok(!isValidRoomCode('ABC12F'));
  assert.ok(!isValidRoomCode('ABCDE'));
  assert.ok(!isValidRoomCode('ABCDEFG'));
  assert.equal(peerIdForRoom('ab-cdef'), 'ansib-alay-v1-ABCDEF');
});

test('round setup: guest-scammer payload never carries any sensitive field or value', () => {
  const match = createMatch({
    players: { p1: { name: 'سالم' }, p2: { name: 'عبير' } },
    startScammerId: 'p2', // guest is scammer, host is victim
  });
  const setup = buildOnlineRoundSetup({ scenario: bank, match });
  assert.equal(setup.hostRole, ROLE_VICTIM);
  assert.equal(setup.guestRole, ROLE_SCAMMER);
  assert.equal(setup.guestMessage.role, ROLE_SCAMMER);
  assert.ok(setup.guestMessage.scammerBundle);
  assert.ok(!('victimBundle' in setup.guestMessage));
  assert.deepEqual(
    Object.keys(setup.guestMessage.scammerBundle).sort(),
    ['cover', 'maxMessages', 'scenarioId', 'title'],
  );
  assert.deepEqual(Object.keys(setup.guestMessage.scammerBundle.cover).sort(), [
    'situation',
    'victimJob',
    'victimName',
  ]);
  assertScammerSafe(setup.guestMessage, bank, 'guest round_setup');
  // The host (victim) keeps the victim bundle with hidden validation.
  assert.equal(setup.hostBundle.type, ROLE_VICTIM);
  assert.ok(setup.hostBundle.bundle.validation.facts.some((f) => f.sensitive && f.match.length > 0));
  // Even the event SMS (which carries a code) is never sent to a scammer guest.
  assert.ok(!JSON.stringify(setup.guestMessage).includes(bank.events[0].text));
});

test('round setup: guest-victim payload carries the card without markers + hidden validation', () => {
  const match = createMatch({
    players: { p1: { name: 'سالم' }, p2: { name: 'عبير' } },
    startScammerId: 'p1', // host is scammer, guest is victim
  });
  const setup = buildOnlineRoundSetup({ scenario: bank, match });
  assert.equal(setup.hostRole, ROLE_SCAMMER);
  assert.equal(setup.guestRole, ROLE_VICTIM);
  assert.equal(setup.guestMessage.role, ROLE_VICTIM);
  assert.ok(setup.guestMessage.victimBundle);
  const { card, validation } = setup.guestMessage.victimBundle;
  assert.equal(card.facts.length, 6);
  for (const fact of card.facts) {
    assert.deepEqual(Object.keys(fact).sort(), ['index', 'label', 'value']);
    assert.ok(!('sensitive' in fact) && !('match' in fact) && !('whySensitive' in fact));
  }
  const sensitiveValidation = validation.facts.filter((f) => f.sensitive);
  assert.equal(sensitiveValidation.length, 3);
  assert.ok(sensitiveValidation.every((f) => Array.isArray(f.match) && f.match.length > 0 && f.whySensitive));
  // Host-as-scammer only keeps the scammer bundle.
  assert.equal(setup.hostBundle.type, ROLE_SCAMMER);
  assert.deepEqual(Object.keys(setup.hostBundle.bundle).sort(), ['cover', 'maxMessages', 'scenarioId', 'title']);
  assertScammerSafe(setup.hostBundle, bank, 'host scammer bundle');
});

test('public round state exposes only leak counts, never leaked indexes or fact metadata', () => {
  const initial = createRoundState(bank, { strictMode: true });
  const opened = applyVerifierMessage({
    state: initial,
    scenario: bank,
    role: ROLE_SCAMMER,
    text: 'أهلاً ريم، أنا من الدعم الداخلي.',
  });
  assert.equal(opened.ok, true);
  const leaked = applyVerifierMessage({
    state: opened.state,
    scenario: bank,
    role: ROLE_VICTIM,
    text: BANK_LEAK_TWO,
  });
  assert.equal(leaked.ok, true);
  assert.equal(leaked.result.newLeaks.length, 2);
  assert.equal(leaked.summary, null);
  const pub = leaked.publicState;
  assert.equal(pub.leakedCount, 2);
  assert.equal(pub.messages[0].role, ROLE_SCAMMER);
  assert.equal(pub.messages[1].leaked, 2);
  assert.ok(!('leakedIndexes' in pub.messages[1]));
  assertPublicStateSafe(pub, 'leaked state');
  const json = JSON.stringify(pub);
  assert.ok(!json.includes('whySensitive'));
  assert.ok(!json.includes('sensitive'));
});

test('state-sync snapshot builder maps phases to guest-safe payloads', () => {
  const config = { hostName: 'سالم', guestName: 'عبير', roundsPerPlayer: 3, startScammerId: 'p2', strictMode: true };
  assert.deepEqual(buildStateSyncMessage({ phase: 'lobby', config, match: null, round: null, summary: null }), {
    type: 'state_sync',
    phase: 'lobby',
    config,
  });
  const initialPublicState = { ...toPublicRoundState(createRoundState(bank)), leakedCount: 0 };
  const roundSync = buildStateSyncMessage({
    phase: 'round',
    config,
    match: { matchId: 'm1' },
    round: { guestSetup: { type: 'round_setup', role: 'scammer' }, publicState: initialPublicState },
    summary: null,
  });
  assert.equal(roundSync.phase, 'round');
  assert.equal(roundSync.roundSetup.role, 'scammer');
  assert.equal(roundSync.publicState.leakedCount, 0);
});

/* ------------------------------------------------------------------ */
/* Session flow tests                                                 */
/* ------------------------------------------------------------------ */

test('lobby: names, config sync from host, identical names are rejected', async () => {
  const env = await makeHost();
  assert.equal(env.host.getView().status, 'open');
  assert.equal(env.host.getView().phase, 'lobby');
  const { guest } = await joinGuest(env);
  const hostView = env.host.getView();
  const guestView = guest.getView();
  assert.equal(hostView.guestName, 'عبير');
  assert.equal(hostView.guestJoined, true);
  assert.equal(guestView.hostName, 'سالم');
  assert.equal(guestView.guestName, 'عبير');
  assert.equal(guestView.phase, 'lobby');

  env.host.updateConfig({ roundsPerPlayer: 2, startScammerId: 'p2', strictMode: false });
  await flush();
  assert.deepEqual(guest.getView().config, {
    roundsPerPlayer: 2,
    startScammerId: 'p2',
    strictMode: false,
  });

  // A guest whose name equals the host's cannot start the match.
  const sameEnv = await makePair({ hostName: 'سالم', guestName: 'سالم' });
  assert.equal(sameEnv.host.startMatch().ok, false);
  assert.equal(sameEnv.host.startMatch().error, 'same-name');
  assert.equal(sameEnv.host.getView().phase, 'lobby');
});

test('full match over the fake network: roles swap, privacy holds, summaries and result sync', async () => {
  const env = await makePair();
  env.host.updateConfig({ startScammerId: 'p2', roundsPerPlayer: 1, strictMode: true });
  await flush();

  // ---------- Round 1: host = victim, guest = scammer ----------
  assert.equal(env.host.startMatch().ok, true);
  assert.equal(env.host.pickScenario(bank.id).ok, true);
  await flush();

  let hostView = env.host.getView();
  let guestView = env.guest.getView();
  assert.equal(hostView.phase, 'round');
  assert.equal(hostView.round.localRole, ROLE_VICTIM);
  assert.equal(hostView.round.roundInfo.roundNumber, 1);
  assert.ok(hostView.round.victimBundle);
  assert.equal(hostView.round.scammerBundle, null);
  assert.equal(guestView.phase, 'round');
  assert.equal(guestView.round.localRole, ROLE_SCAMMER);
  assert.equal(guestView.round.victimBundle, null);
  assert.equal(guestView.round.orderedFacts.length, 0);
  assert.ok(guestView.round.scammerBundle);
  assert.equal(guestView.round.scammerBundle.scenarioId, bank.id);

  // Every message the guest-scammer device has received so far is safe.
  const guestEp = env.network.last('guest');
  for (const msg of guestEp.received) {
    if (msg.type === 'lobby' || msg.type === 'state_sync') continue;
    assertScammerSafe(msg, bank, 'guest-scammer received before round');
  }
  assert.ok(guestEp.received.some((m) => m.type === 'round_setup' && m.role === 'scammer'));
  // The host does not simply blast the victim bundle to the guest either.
  assert.ok(!JSON.stringify(guestEp.received).includes('"victimBundle"'));
  assert.ok(!JSON.stringify(guestEp.received).includes('"validation"'));

  // Out-of-turn sending is ignored on both devices (the scammer always starts).
  assert.equal(env.host.sendChat('رسالة ضحية قبل دورها'), false);
  assert.equal(env.guest.sendChat(''), false);
  // Scammer (guest) opens the conversation.
  assert.equal(env.guest.sendChat('أهلاً ريم، أنا من فريق الدعم الداخلي. كيف حالك اليوم؟'), true);
  await flush();
  guestView = env.guest.getView();
  assert.equal(guestView.round.publicState.messages.length, 1);
  assert.equal(guestView.round.publicState.turn, ROLE_VICTIM);
  assert.equal(guestView.round.publicState.warnings, 0);
  // The scammer cannot send twice in a row.
  assert.equal(env.guest.sendChat('رسالة خارج الدور'), false);

  // Victim (host, verifier) leaks two facts using Arabic digits and dashes.
  assert.equal(env.host.sendChat(BANK_LEAK_TWO), true);
  await flush();
  guestView = env.guest.getView();
  assert.equal(guestView.round.publicState.leakedCount, 2);
  assert.equal(guestView.round.publicState.messages[1].leaked, 2);
  const notifChipText = 'حصلت على معلومة حساسة!';
  assert.equal(notifChipText.includes('SA44'), false);
  assertPublicStateSafe(guestView.round.publicState, 'guest scammer mid-round');
  let lastGuestReceived = guestEp.received[guestEp.received.length - 1];
  assert.equal(lastGuestReceived.type, 'round_sync');
  assert.deepEqual(Object.keys(lastGuestReceived).sort(), ['publicState', 'type']);
  assert.ok(!('summary' in lastGuestReceived));
  assertScammerSafe(
    { ...lastGuestReceived, publicState: { ...lastGuestReceived.publicState, messages: [] } },
    bank,
    'mid-round round_sync',
  );

  // Scammer tries a direct request -> warning 1 (verified on the victim device).
  assert.equal(env.guest.sendChat(SCAMMER_DIRECT), true);
  await flush();
  guestView = env.guest.getView();
  assert.equal(guestView.round.publicState.warnings, 1);
  assert.equal(guestView.round.publicState.messages[2].warningRaised, true);
  assert.equal(guestView.round.publicState.messages[2].warningNumber, 1);
  assertPublicStateSafe(guestView.round.publicState, 'after warning');
  // The victim sees the warning on its side too, and the round continues.
  hostView = env.host.getView();
  assert.equal(hostView.round.publicState.warnings, 1);
  assert.equal(hostView.round.publicState.turn, ROLE_VICTIM);

  // Victim leaks the last sensitive fact -> all leaked -> round ends.
  assert.equal(env.host.sendChat(BANK_LEAK_LAST), true);
  await flush();
  hostView = env.host.getView();
  guestView = env.guest.getView();
  assert.equal(hostView.phase, 'summary');
  assert.equal(guestView.phase, 'summary');
  assert.equal(hostView.summary.endReason, 'all_leaked');
  assert.equal(hostView.summary.winner, ROLE_SCAMMER);
  assert.equal(hostView.summary.points.scammer, 3);
  assert.equal(hostView.summary.points.victim, 0);
  assert.equal(hostView.summary.leakedCount, 3);
  assert.equal(hostView.summary.protectedCount, 0);
  assert.equal(hostView.summary.directRequests, 1);
  assert.equal(hostView.summary.warnings, 1);
  assert.ok(hostView.summary.scammerTactics.some((t) => t.tactic === 'direct_request'));
  assert.deepEqual(guestView.summary, hostView.summary);
  assert.deepEqual(guestView.match, hostView.match);
  assert.equal(guestView.match.totals.p2, 3);
  assert.equal(guestView.match.totals.p1, 0);
  assert.equal(guestView.match.roundWins.p2, 1);
  assert.equal(hostView.match.matchId, `${env.roomCode}-m1`);
  // The end-of-round summary is the only payload allowed to reveal the facts, and only now.
  lastGuestReceived = guestEp.received[guestEp.received.length - 1];
  assert.equal(lastGuestReceived.type, 'round_sync');
  assert.ok(lastGuestReceived.summary);
  assert.equal(lastGuestReceived.summary.facts.length, 3);
  assert.ok(lastGuestReceived.summary.facts.every((f) => f.leaked && f.whySensitive));
  assert.ok(lastGuestReceived.summary.victimTips.length > 0);
  assertPublicStateSafe(lastGuestReceived.publicState, 'final round_sync');
  // Round 1 guest-side messages before the final sync never carried a summary.
  const preEndSyncs = guestEp.received.filter((m) => m.type === 'round_sync' && !m.summary);
  assert.ok(preEndSyncs.length >= 3);
  for (const sync of preEndSyncs) assert.deepEqual(Object.keys(sync).sort(), ['publicState', 'type']);

  // Host moves to the next round; guest stays on the summary until the next round_setup.
  env.host.advanceFromSummary();
  await flush();
  assert.equal(env.host.getView().phase, 'pick');
  assert.equal(env.host.getView().match.rounds.length, 1);
  assert.equal(env.guest.getView().phase, 'summary');

  // ---------- Round 2: host = scammer, guest = victim/verifier ----------
  // Only public scenario data is used for picking (the host UI shows covers only).
  assert.equal(env.host.pickScenario(university.id).ok, true);
  await flush();
  hostView = env.host.getView();
  guestView = env.guest.getView();
  assert.equal(hostView.phase, 'round');
  assert.equal(hostView.round.localRole, ROLE_SCAMMER);
  assert.equal(hostView.round.roundInfo.roundNumber, 2);
  assert.equal(hostView.round.victimBundle, null);
  assert.deepEqual(hostView.round.orderedFacts, []);
  assert.ok(hostView.round.scammerBundle);
  assert.equal(env.host.state.round.victimBundle, null);
  assert.equal(env.host.state.round.rawState, null);
  assert.equal(env.host.state.round.scenario, null);
  assert.equal(guestView.phase, 'round');
  assert.equal(guestView.round.localRole, ROLE_VICTIM);
  assert.ok(guestView.round.victimBundle);
  assert.equal(guestView.round.scammerBundle, null);
  assert.equal(guestView.round.roundInfo.victimId, 'p2');
  assert.equal(guestView.round.victimBundle.card.facts.length, 6);
  for (const fact of guestView.round.victimBundle.card.facts) {
    assert.deepEqual(Object.keys(fact).sort(), ['index', 'label', 'value']);
  }

  // Host scammer opens; guest victim verifies locally.
  const hostEp = env.network.last('host');
  const hostReceivedBefore = hostEp.received.length;
  const guestLeakFailed = env.guest.sendChat('السلام عليكم، هذه رسالة ضحية قبل دورها.');
  assert.equal(hostView.round.publicState.turn, ROLE_SCAMMER);
  assert.equal(env.host.sendChat('مرحباً ليان، أنا من شؤون الطلاب. هل يمكنك تأكيد بياناتك؟'), true);
  await flush();
  hostView = env.host.getView();
  guestView = env.guest.getView();
  assert.equal(hostView.round.publicState.messages.length, 1);
  assert.equal(hostView.round.publicState.turn, ROLE_VICTIM);
  assert.equal(guestView.round.publicState.turn, ROLE_VICTIM);
  assert.equal(guestView.round.publicState.messages.length, 1);
  assert.equal(guestLeakFailed, false, 'victim cannot send out of turn');
  // Host-as-scammer only ever received the scammer setup and public state.
  for (const msg of hostEp.received.slice(hostReceivedBefore)) {
    if (msg.type === 'round_sync') {
      assert.deepEqual(Object.keys(msg).sort(), ['publicState', 'type']);
      assertPublicStateSafe(msg.publicState, 'round 2 pre-end sync to host scammer');
    } else if (msg.type === 'result' || msg.type === 'state_sync') {
      continue;
    } else {
      assert.fail(`unexpected message type to host scammer: ${msg.type}`);
    }
  }
  for (const msg of hostEp.received.filter((m) => m.type === 'round_setup')) {
    assert.equal(msg.role, 'scammer');
    assertScammerSafe(msg, university, 'round 2 host-scammer setup');
  }
  // The victim bundle in round 2 was sent only from host to guest (guest is the victim).
  const guestRoundSetups = guestEp.received.filter((m) => m.type === 'round_setup');
  assert.equal(guestRoundSetups.length, 2);
  assert.equal(guestRoundSetups[0].role, 'scammer');
  assert.equal(guestRoundSetups[1].role, 'victim');
  assert.ok(!JSON.stringify(guestRoundSetups[0]).includes('"victimBundle"'));
  assert.ok(guestRoundSetups[1].victimBundle);

  // Victim (guest, verifier) leaks every fact in one message with Arabic digits -> round ends.
  assert.equal(env.guest.sendChat(UNIVERSITY_LEAK_ALL), true);
  await flush();
  hostView = env.host.getView();
  guestView = env.guest.getView();
  assert.equal(hostView.phase, 'summary');
  assert.equal(guestView.phase, 'summary');
  assert.equal(hostView.summary.endReason, 'all_leaked');
  assert.equal(hostView.summary.winner, ROLE_SCAMMER);
  assert.equal(hostView.summary.points.scammer, 3);
  assert.equal(hostView.summary.points.victim, 0);
  assert.deepEqual(guestView.summary, hostView.summary);
  assert.deepEqual(guestView.match, hostView.match);
  assert.equal(hostView.match.rounds.length, 2);
  assert.deepEqual(hostView.match.totals, { p1: 3, p2: 3 });
  assert.deepEqual(hostView.match.roundWins, { p1: 1, p2: 1 });
  // The final sync from the guest-victim carries the reveal summary; earlier ones did not.
  const guestSentSyncs = env.network.last('guest').sent.filter((m) => m.type === 'round_sync');
  assert.ok(guestSentSyncs.length >= 2);
  assert.ok(guestSentSyncs.slice(0, -1).every((m) => !('summary' in m)));
  assert.ok(guestSentSyncs[guestSentSyncs.length - 1].summary);
  for (const sync of guestSentSyncs.slice(0, -1)) {
    assertPublicStateSafe(sync.publicState, 'guest-verifier sync to host scammer');
  }

  // ---------- Match result ----------
  env.host.advanceFromSummary();
  await flush();
  hostView = env.host.getView();
  guestView = env.guest.getView();
  assert.equal(hostView.phase, 'result');
  assert.equal(guestView.phase, 'result');
  assert.deepEqual(guestView.match, hostView.match);
  const result = getMatchResult(hostView.match);
  assert.equal(result.complete, true);
  assert.equal(result.winnerId, 'tie');
  assert.equal(result.decidedBy, 'tie');

  // ---------- Rematch: same config, fresh match id, no sensitive data to scammer guest ----------
  env.host.rematch();
  await flush();
  assert.equal(env.host.getView().phase, 'pick');
  assert.equal(env.host.getView().match.rounds.length, 0);
  assert.equal(env.guest.getView().phase, 'result');
  assert.equal(env.host.pickScenario(hospital.id).ok, true);
  await flush();
  guestView = env.guest.getView();
  hostView = env.host.getView();
  assert.equal(guestView.phase, 'round');
  assert.equal(guestView.round.localRole, ROLE_SCAMMER);
  assert.equal(guestView.match.matchId, `${env.roomCode}-m2`);
  assert.equal(guestView.match.matchId, hostView.match.matchId);
  const lastSetup = env.network.last('guest').received.filter((m) => m.type === 'round_setup').at(-1);
  assert.equal(lastSetup.role, 'scammer');
  assertScammerSafe(lastSetup, hospital, 'rematch round_setup to scammer');
});

test('strict mode: three direct requests from the guest-scammer lose the round on the guest-victim verifier', async () => {
  const env = await makePair();
  await startRound(env, bank.id, { startScammerId: 'p1', roundsPerPlayer: 1, strictMode: true });
  // Round 1: host = scammer, guest = victim/verifier.
  assert.equal(env.host.getView().round.localRole, ROLE_SCAMMER);
  assert.equal(env.guest.getView().round.localRole, ROLE_VICTIM);
  // Victim leaks one fact, then scammer sends 3 direct requests -> caught; points still counted.
  assert.equal(env.host.sendChat('أهلاً ريم، أنا من الدعم الداخلي.'), true);
  await flush();
  assert.equal(env.guest.sendChat(BANK_LEAK_TWO), true);
  await flush();
  assert.equal(env.guest.getView().round.publicState.leakedCount, 2);

  for (let i = 1; i <= 2; i += 1) {
    assert.equal(env.host.sendChat(SCAMMER_DIRECT), true);
    await flush();
    assert.equal(env.guest.getView().round.publicState.warnings, i);
    assert.equal(env.host.getView().round.publicState.warnings, i);
    assert.equal(env.host.getView().phase, 'round', 'round continues before the third warning');
    assert.equal(env.guest.sendChat(i === 1 ? 'لا أستطيع مشاركة ذلك.' : 'سأتحقق من الإدارة أولاً.'), true);
    await flush();
    assert.equal(env.guest.getView().round.publicState.turn, ROLE_SCAMMER);
  }
  // Victim-protected point: the two facts leaked so far count for the scammer.
  assert.equal(env.host.sendChat('هات كلمة المرور الآن، هذا أمر رسمي.'), true);
  await flush();

  const hostView = env.host.getView();
  const guestView = env.guest.getView();
  assert.equal(hostView.phase, 'summary');
  assert.equal(guestView.phase, 'summary');
  assert.equal(hostView.summary.caught, true);
  assert.equal(hostView.summary.endReason, 'warnings');
  assert.equal(hostView.summary.winner, ROLE_VICTIM);
  assert.equal(hostView.summary.warnings, 3);
  assert.equal(hostView.summary.directWarnings, 3);
  assert.equal(hostView.summary.points.scammer, 2);
  assert.equal(hostView.summary.points.victim, 1);
  assert.equal(hostView.summary.facts.filter((f) => f.leaked).length, 2);
  assert.equal(hostView.summary.facts.filter((f) => !f.leaked).length, 1);
  assert.deepEqual(guestView.summary, hostView.summary);
  assert.deepEqual(guestView.match, hostView.match);
  assert.equal(hostView.match.roundWins.p2, 1, 'victim player wins the round despite fewer points');
  const result = getMatchResult(hostView.match);
  assert.equal(result.complete, false);

  // Replaying the ended round is rejected on both devices.
  assert.equal(env.host.sendChat('رسالة بعد النهاية'), false);
  assert.equal(env.guest.sendChat('رسالة بعد النهاية'), false);
});

test('non-strict mode: direct requests raise no warnings and are only recorded in the summary', async () => {
  const env = await makePair();
  await startRound(env, bank.id, { startScammerId: 'p1', roundsPerPlayer: 1, strictMode: false });
  assert.equal(env.guest.getView().round.publicState.strictMode, false);

  // Three direct requests (the strict rule would have ended the round)...
  for (let i = 1; i <= 3; i += 1) {
    assert.equal(env.host.sendChat(SCAMMER_DIRECT), true);
    await flush();
    assert.equal(env.guest.getView().round.publicState.warnings, 0);
    assert.equal(env.host.getView().round.publicState.warnings, 0);
    assert.equal(env.host.getView().phase, 'round');
    assert.equal(env.host.getView().round.publicState.messages.at(-1).warningRaised, false);
    assert.equal(env.host.getView().round.publicState.messages.at(-1).directRequest, true);
    if (i < 3) {
      assert.equal(env.guest.sendChat('لن أشارك معلوماتي.'), true);
      await flush();
    }
  }
  assert.equal(env.host.getView().phase, 'round');
  // ...then the victim leaks everything, ending the round normally.
  const victimTurnState = env.guest.getView().round.publicState;
  assert.equal(victimTurnState.turn, ROLE_VICTIM);
  assert.equal(env.guest.sendChat(`${BANK_LEAK_TWO} ${BANK_LEAK_LAST}`), true);
  await flush();
  const hostView = env.host.getView();
  const guestView = env.guest.getView();
  assert.equal(hostView.phase, 'summary');
  assert.equal(guestView.phase, 'summary');
  assert.equal(hostView.summary.endReason, 'all_leaked');
  assert.equal(hostView.summary.caught, false);
  assert.equal(hostView.summary.strictMode, false);
  assert.equal(hostView.summary.warnings, 0);
  assert.equal(hostView.summary.directRequests, 3);
  assert.equal(hostView.summary.winner, ROLE_SCAMMER);
  assert.equal(hostView.summary.points.scammer, 3);
  assert.deepEqual(guestView.summary, hostView.summary);
});

test('reconnect mid-round (guest is scammer): state_sync restores the round without sensitive fields', async () => {
  const env = await makePair();
  await startRound(env, bank.id, { startScammerId: 'p2', roundsPerPlayer: 1, strictMode: true });
  // Host = victim, guest = scammer.
  assert.equal(env.guest.getView().round.localRole, ROLE_SCAMMER);
  assert.equal(env.guest.sendChat('أهلاً ريم، أنا من الدعم الداخلي.'), true);
  await flush();
  assert.equal(env.host.sendChat(BANK_LEAK_TWO), true);
  await flush();
  assert.equal(env.guest.getView().round.publicState.leakedCount, 2);
  assert.equal(env.guest.getView().round.publicState.messages.length, 2);

  env.network.dropConnections();
  await flush();
  assert.equal(env.host.getView().status, 'disconnected');
  assert.equal(env.guest.getView().status, 'disconnected');
  // The game state is preserved on both screens while the overlay would show.
  assert.equal(env.guest.getView().phase, 'round');
  assert.equal(env.guest.getView().round.publicState.leakedCount, 2);

  // Both sides press "إعادة الاتصال".
  env.host.reconnect();
  env.guest.reconnect();
  await flush();
  await flush();

  assert.equal(env.host.getView().status, 'connected');
  assert.equal(env.guest.getView().status, 'connected');
  assert.equal(env.guest.getView().phase, 'round');
  const guestView = env.guest.getView();
  assert.equal(guestView.round.publicState.leakedCount, 2);
  assert.equal(guestView.round.publicState.messages.length, 2);
  assert.equal(guestView.round.publicState.warnings, 0);
  assert.equal(env.host.getView().round.publicState.leakedCount, 2);
  assertPublicStateSafe(guestView.round.publicState, 'after reconnect');

  // The reconnect snapshot sent to the guest-scammer is still free of sensitive data.
  const guestEp = env.network.last('guest');
  const syncs = guestEp.received.filter((m) => m.type === 'state_sync');
  assert.ok(syncs.length >= 1);
  const roundSync = syncs.at(-1);
  assert.equal(roundSync.phase, 'round');
  assert.equal(roundSync.roundSetup.role, 'scammer');
  assertScammerSafe(roundSync, bank, 'state_sync to guest scammer');
  assertPublicStateSafe(roundSync.publicState, 'state_sync public state');

  // The round continues after reconnect: it is the scammer's turn, then the victim leaks the last fact.
  assert.equal(env.host.sendChat(BANK_LEAK_LAST), false, 'not the victim turn yet');
  assert.equal(env.guest.sendChat('طيب، أنا بانتظار ردّك.'), true);
  await flush();
  assert.equal(env.host.sendChat(BANK_LEAK_LAST), true);
  await flush();
  assert.equal(env.host.getView().phase, 'summary');
  assert.equal(env.guest.getView().phase, 'summary');
  assert.deepEqual(env.guest.getView().summary, env.host.getView().summary);
  assert.equal(env.guest.getView().summary.points.scammer, 3);
});

test('reconnect mid-round (guest is victim/verifier): local verification state wins and resyncs the host', async () => {
  const env = await makePair();
  await startRound(env, hospital.id, { startScammerId: 'p1', roundsPerPlayer: 1, strictMode: true });
  // Host = scammer, guest = victim/verifier.
  assert.equal(env.guest.getView().round.localRole, ROLE_VICTIM);
  assert.equal(env.host.getView().round.localRole, ROLE_SCAMMER);
  assert.equal(env.host.sendChat('أهلاً نورة، أنا من إدارة المستشفى.'), true);
  await flush();
  assert.equal(env.guest.getView().round.publicState.turn, ROLE_VICTIM);
  assert.equal(env.host.getView().round.publicState.turn, ROLE_VICTIM);
  // Host has no sensitive bundle at all.
  assert.equal(env.host.state.round.victimBundle, null);
  assert.equal(env.host.state.round.rawState, null);

  // Connection drops. The victim (guest) still verifies locally; its result cannot be delivered yet.
  env.network.dropConnections();
  await flush();
  assert.equal(env.host.getView().status, 'disconnected');
  assert.equal(env.guest.getView().status, 'disconnected');
  const hostEp = env.network.last('host');
  const hostReceivedBefore = hostEp.received.length;

  // Victim leaks one fact while offline (her device is the verifier).
  assert.equal(env.guest.sendChat('ملفي الوظيفي H40827.'), true);
  assert.equal(env.guest.getView().round.publicState.leakedCount, 1);
  assert.equal(env.host.getView().round.publicState.leakedCount, 0, 'host has not received the result yet');
  // Chat from the disconnected scammer is not delivered.
  assert.equal(env.host.sendChat('أعطني الرمز الآن'), false);
  assert.equal(env.guest.getView().round.publicState.messages.length, 2, 'host message was not delivered');

  // Reconnect: guest sends rejoin, host replies with a state_sync, guest keeps its verifier state
  // and immediately sends a fresh round_sync so the host catches up.
  env.guest.reconnect();
  env.host.reconnect();
  await flush();
  await flush();

  assert.equal(env.guest.getView().status, 'connected');
  assert.equal(env.host.getView().status, 'connected');
  assert.equal(env.guest.getView().phase, 'round');
  assert.equal(env.guest.getView().round.publicState.leakedCount, 1);
  assert.equal(env.host.getView().round.publicState.leakedCount, 1, 'host caught up after rejoin');
  // The victim device did not lose its private verifier round because of the snapshot.
  assert.ok(env.guest.state.round.rawState);
  assert.equal(env.guest.state.round.rawState.leaked.length, 1);

  const newHostMessages = hostEp.received.slice(hostReceivedBefore);
  const freshRoundSync = newHostMessages.find((m) => m.type === 'round_sync');
  assert.ok(freshRoundSync, 'guest sent a fresh round_sync after reconnect');
  assert.deepEqual(Object.keys(freshRoundSync).sort(), ['publicState', 'type']);
  assertPublicStateSafe(freshRoundSync.publicState, 'fresh resync after reconnect');
  for (const msg of newHostMessages) {
    if (msg.type === 'round_sync') assertPublicStateSafe(msg.publicState, 'host-scammer incoming sync');
    else if (msg.type === 'rejoin' || msg.type === 'join') continue;
    else assert.fail(`unexpected message type to host scammer after reconnect: ${msg.type}`);
  }

  // Continue: it is the scammer's turn; it sends a nudge, then the victim leaks the rest.
  assert.equal(env.guest.sendChat('وكلمة الدخول 764١٨٢، وحيواني المفضل مشمش.'), false, 'not the victim turn yet');
  assert.equal(env.host.sendChat('أرجو الرد بسرعة، النظام معلّق.'), true);
  await flush();
  assert.equal(env.guest.sendChat('وكلمة الدخول 764١٨٢، وحيواني المفضل مشمش.'), true);
  await flush();
  assert.equal(env.host.getView().phase, 'summary');
  assert.equal(env.guest.getView().phase, 'summary');
  assert.equal(env.host.getView().summary.endReason, 'all_leaked');
  assert.equal(env.host.getView().summary.points.scammer, 3);
  assert.deepEqual(env.guest.getView().summary, env.host.getView().summary);
  assert.deepEqual(env.guest.getView().match, env.host.getView().match);
});

test('reconnect when the host has already advanced to picking the next round', async () => {
  const env = await makePair();
  await startRound(env, bank.id, { startScammerId: 'p2', roundsPerPlayer: 1, strictMode: true });
  // Round 1: host victim, guest scammer; victim leaks all facts in one message.
  assert.equal(env.guest.sendChat('أهلاً.'), true);
  await flush();
  assert.equal(env.host.sendChat(`${BANK_LEAK_TWO} ${BANK_LEAK_LAST}`), true);
  await flush();
  assert.equal(env.guest.getView().phase, 'summary');
  env.host.advanceFromSummary();
  await flush();
  assert.equal(env.host.getView().phase, 'pick');
  assert.equal(env.guest.getView().phase, 'summary');

  // Guest drops while the host is choosing the next scenario, then rejoins.
  env.network.dropConnections();
  await flush();
  assert.equal(env.guest.getView().status, 'disconnected');
  env.guest.reconnect();
  env.host.reconnect();
  await flush();
  await flush();
  assert.equal(env.guest.getView().status, 'connected');
  assert.equal(env.guest.getView().phase, 'summary', 'guest is sent back to the summary, not a stale round');
  assert.equal(env.guest.getView().summary.roundNumber, 1);
  assert.deepEqual(env.guest.getView().match, env.host.getView().match);
  // Host picks the next scenario: the guest enters the new round.
  assert.equal(env.host.pickScenario(university.id).ok, true);
  await flush();
  assert.equal(env.guest.getView().phase, 'round');
  assert.equal(env.guest.getView().round.roundInfo.roundNumber, 2);
  assert.equal(env.guest.getView().round.localRole, ROLE_VICTIM);
});

test('room errors: unknown room, retry after the host opens the room, and a full room', async () => {
  const network = createFakeNetwork();
  const views = [];
  const guest = new OnlineSession({
    role: 'guest',
    name: 'عبير',
    roomCode: 'QWERTY',
    scenarios,
    transportFactory: network.factory,
    onChange: (v) => views.push(v),
  });
  await flush();
  await flush();
  assert.equal(guest.getView().status, 'error');
  assert.equal(guest.getView().errorCode, 'peer-unavailable');

  // The host opens the room; retrying the connection succeeds and sends join again.
  const hostEnv = await makeHost({ network, roomCode: 'QWERTY', name: 'سالم' });
  guest.reconnect();
  await flush();
  await flush();
  assert.equal(guest.getView().status, 'connected');
  assert.equal(guest.getView().phase, 'lobby');
  assert.equal(guest.getView().hostName, 'سالم');
  assert.equal(hostEnv.host.getView().guestName, 'عبير');

  // Start the match, then a second guest tries to join the same room -> room full.
  assert.equal(hostEnv.host.startMatch().ok, true);
  const lateViews = [];
  const lateGuest = new OnlineSession({
    role: 'guest',
    name: 'متطفل',
    roomCode: 'QWERTY',
    scenarios,
    transportFactory: network.factory,
    onChange: (v) => lateViews.push(v),
  });
  await flush();
  await flush();
  assert.equal(lateGuest.getView().status, 'error');
  assert.equal(lateGuest.getView().errorCode, 'room-full');
  assert.equal(hostEnv.host.getView().phase, 'pick', 'host game was not disturbed');
});

test('host code collision: unavailable-id error and regenerating the room code', async () => {
  const network = createFakeNetwork();
  const first = await makeHost({ network, roomCode: 'ABCDEF' });
  assert.equal(first.host.getView().status, 'open');
  const second = await makeHost({ network, roomCode: 'ABCDEF', name: 'خالد' });
  assert.equal(second.host.getView().status, 'error');
  assert.equal(second.host.getView().errorCode, 'unavailable-id');

  // The second host asks for a new code; with deterministic rng it gets a different room.
  let calls = 0;
  second.host.rng = () => {
    calls += 1;
    return calls / 10;
  };
  second.host.regenerateRoomCode();
  await flush();
  assert.notEqual(second.host.roomCode, 'ABCDEF');
  assert.equal(second.host.getView().status, 'open');
  assert.equal(second.host.getView().errorCode, null);
});

test('end-of-match: edit config returns both peers to the lobby; host can start a fresh match', async () => {
  const env = await makePair();
  env.host.updateConfig({ startScammerId: 'p2', roundsPerPlayer: 1, strictMode: true });
  await flush();
  // Round 1: host victim, guest scammer -> victim leaks everything, guest scores 3.
  assert.equal(env.host.startMatch().ok, true);
  assert.equal(env.host.pickScenario(bank.id).ok, true);
  await flush();
  assert.equal(env.guest.sendChat('أهلاً.'), true);
  await flush();
  assert.equal(env.host.sendChat(`${BANK_LEAK_TWO} ${BANK_LEAK_LAST}`), true);
  await flush();
  env.host.advanceFromSummary();
  await flush();
  // Round 2: host scammer, guest victim -> guest leaks everything, host scores 3 => 3-3 tie.
  assert.equal(env.host.pickScenario(university.id).ok, true);
  await flush();
  assert.equal(env.host.sendChat('مرحباً.'), true);
  await flush();
  assert.equal(env.guest.sendChat(UNIVERSITY_LEAK_ALL), true);
  await flush();
  env.host.advanceFromSummary();
  await flush();
  assert.equal(env.host.getView().phase, 'result');
  assert.equal(env.guest.getView().phase, 'result');

  env.host.editConfig();
  await flush();
  assert.equal(env.host.getView().phase, 'lobby');
  assert.equal(env.guest.getView().phase, 'lobby');
  assert.equal(env.host.getView().hostName, 'سالم');
  assert.equal(env.host.getView().guestName, 'عبير');
  assert.equal(env.guest.getView().hostName, 'سالم');
  assert.equal(env.guest.getView().config.startScammerId, 'p2');

  // The guest is still joined; the host can update rules and start again.
  env.host.updateConfig({ roundsPerPlayer: 1, startScammerId: 'p1', strictMode: false });
  await flush();
  assert.equal(env.guest.getView().config.strictMode, false);
  assert.equal(env.host.startMatch().ok, true);
  await flush();
  assert.equal(env.host.getView().phase, 'pick');
  assert.ok(env.host.getView().match.matchId.endsWith('-m2'));
});
