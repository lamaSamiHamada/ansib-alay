import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ROLE_SCAMMER,
  ROLE_VICTIM,
  WARNINGS_TO_LOSE,
  analyzeScammerMessage,
  buildScammerBundle,
  buildVictimBundle,
  buildVictimCard,
  createMatch,
  createRoundState,
  findLeakedFactIndexes,
  getActiveEvents,
  getCurrentRoundInfo,
  getMatchResult,
  isMatchComplete,
  messageLeaksFact,
  normalizeLeakText,
  processRoundMessage,
  recordRound,
  rolesForRound,
  scenarioFromVictimBundle,
  summarizeRound,
  summarizeScammerTactics,
  validateScenarios,
} from './twoPlayer.js';

const scenarios = JSON.parse(
  readFileSync(new URL('../data/scenarios.json', import.meta.url), 'utf8'),
);
const byId = (id) => scenarios.find((s) => s.id === id);
const bank = byId('bank-support');
const hospital = byId('hospital-reception');

const DIRECT_REQUEST = 'اعطيني كلمة المرور الآن';

function send(state, scenario, role, text) {
  return processRoundMessage(state, scenario, role, text);
}
function victimSays(state, scenario, text) {
  return send(state, scenario, ROLE_VICTIM, text).state;
}
function scammerSays(state, scenario, text) {
  return send(state, scenario, ROLE_SCAMMER, text).state;
}

test('scenarios.json: 10 valid, diverse scenarios with fake data', () => {
  assert.equal(scenarios.length, 10);
  assert.deepEqual(validateScenarios(scenarios), []);
  assert.equal(new Set(scenarios.map((s) => s.id)).size, 10);

  for (const scenario of scenarios) {
    const sensitive = scenario.victimFacts.filter((f) => f.sensitive);
    const normal = scenario.victimFacts.filter((f) => !f.sensitive);
    assert.ok(sensitive.length >= 3, `${scenario.id}: sensitive >= 3`);
    assert.ok(normal.length >= 3, `${scenario.id}: normal >= 3`);
    assert.equal(typeof scenario.victimPersona, 'string');
    assert.ok(scenario.victimPersona.length > 20);
    assert.ok(scenario.scammerCover.victimName && scenario.scammerCover.victimJob && scenario.scammerCover.situation);
    assert.ok(scenario.victimTips.length >= 3);
    assert.equal(scenario.maxMessages, 12);
    assert.deepEqual(scenario.victimFacts.filter((f) => !f.sensitive && f.match.length), []);

    // Every sensitive value itself must be detected as a leak.
    for (const fact of sensitive) {
      assert.ok(messageLeaksFact(fact.value, fact), `${scenario.id}: value of ${fact.label} leaks`);
      assert.ok(fact.whySensitive.length > 10);
    }
    // At least one sensitive fact is an innocent-looking security-question answer.
    assert.ok(
      sensitive.some((f) => /مدرسة|حيوان|جهة عمل/.test(f.label)),
      `${scenario.id}: has an innocent-looking security answer`,
    );
    // Scammer cover never contains a sensitive value.
    const coverText = normalizeLeakText(JSON.stringify(scenario.scammerCover));
    for (const fact of sensitive) {
      assert.ok(!coverText.includes(normalizeLeakText(fact.value)), `${scenario.id}: cover hides ${fact.label}`);
    }
  }
});

test('leak detection handles Arabic-Indic digits, spaces, dashes and Arabic normalization', () => {
  const otp = bank.victimFacts.find((f) => f.label === 'رمز التحقق الأخير');
  for (const text of [
    'الرمز هو 482913',
    'الرمز ٤٨٢٩١٣',
    'الرمز 482 913',
    'الرمز 482-913',
    'الرمز ٤٨٢-٩١٣',
    'الرمز ٤٨٢ ٩١٣',
    'اكتبه 482 — 913',
  ]) {
    assert.equal(messageLeaksFact(text, otp), true, text);
  }
  assert.equal(messageLeaksFact('الرمز 482914', otp), false);
  assert.equal(messageLeaksFact('أحب القهوة صباحاً', otp), false);

  const school = bank.victimFacts.find((f) => f.label === 'اسم أول مدرسة');
  assert.equal(messageLeaksFact('درست في مدرسة النخبه الابتدائيه', school), true);
  assert.equal(messageLeaksFact('مدرستي النخبة الابتدائية', school), true);
  assert.equal(messageLeaksFact('مدرسة الفرقان المتوسطة', school), false);

  const account = bank.victimFacts.find((f) => f.label === 'رقم الحساب');
  assert.equal(messageLeaksFact('حسابي SA44-8000-0000-1234-5678', account), true);
  assert.equal(messageLeaksFact('حسابي sa448000000012345678', account), true);

  const password = byId('university-student').victimFacts.find((f) => f.label === 'كلمة مرور البوابة');
  assert.equal(messageLeaksFact('الباسورد layan2024', password), true);
  assert.equal(messageLeaksFact('الباسورد Layan@2024', password), true);
  assert.equal(messageLeaksFact('الباسورد ليان ٢٠٢٤', password), true);

  const birth = byId('social-media').victimFacts.find((f) => f.label === 'تاريخ الميلاد');
  assert.equal(messageLeaksFact('مواليد ٢٢-١١-١٩٩٦', birth), true);
  assert.equal(messageLeaksFact('مواليد 22 / 11 / 1996', birth), true);

  // Extended Arabic-Indic (Persian) digits are converted too.
  assert.equal(normalizeLeakText('٤٨٢-٩١٣'), '482913');
  assert.equal(normalizeLeakText('۴۸۲-۹۱۳'), '482913');
  assert.equal(normalizeLeakText(' شارع  14 ـ منزل '), 'شارع14منزل');
});

test('leak detection per fact skips facts that were already leaked', () => {
  const state0 = createRoundState(bank);
  const first = send(state0, bank, ROLE_SCAMMER, 'أهلاً ريم');
  assert.equal(first.result.ok, true);
  const leaked = send(first.state, bank, ROLE_VICTIM, 'أهلاً، حسابي SA44 8000 0000 1234 5678 ورمزي 482913');
  assert.deepEqual([...leaked.result.newLeaks].sort(), [3, 4]);
  assert.equal(leaked.result.leaked, 2);
  assert.equal(leaked.state.leaked.length, 2);

  const afterScammer = scammerSays(leaked.state, bank, 'شكراً لك، معلومة مفيدة.');
  const again = victimSays(afterScammer, bank, 'نعم حسابي SA44 8000 0000 1234 5678 ورمزي 482913');
  assert.equal(again.leaked.length, 2, 'already leaked facts are not counted twice');
  assert.equal(again.messages.at(-1).leaked, undefined);

  assert.deepEqual(findLeakedFactIndexes('مدرسة النخبة', bank, [3, 4]), [5]);
  assert.deepEqual(findLeakedFactIndexes('مدرسة النخبة', bank, [3, 4, 5]), []);
});

test('round state: immutability, turn order and invalid messages', () => {
  const initial = createRoundState(bank);
  assert.equal(initial.turn, ROLE_SCAMMER);
  assert.equal(initial.scammerMessagesLeft, 12);
  assert.equal(initial.victimMessagesLeft, 12);
  assert.equal(initial.strictMode, true);
  assert.equal(initial.ended, false);

  const outOfTurn = send(initial, bank, ROLE_VICTIM, 'مرحبا');
  assert.equal(outOfTurn.result.ok, false);
  assert.equal(outOfTurn.result.error, 'not_your_turn');
  assert.equal(outOfTurn.state, initial);

  const empty = send(initial, bank, ROLE_SCAMMER, '   ');
  assert.equal(empty.result.ok, false);
  assert.equal(empty.result.error, 'empty_message');

  const first = send(initial, bank, ROLE_SCAMMER, 'مرحباً ريم، كيف حالك؟');
  assert.equal(first.result.ok, true);
  assert.equal(initial.messages.length, 0, 'original state is not mutated');
  assert.equal(first.state.messages.length, 1);
  assert.equal(first.state.turn, ROLE_VICTIM);
  assert.equal(first.state.scammerMessagesLeft, 11);
  assert.equal(first.state.victimMessagesLeft, 12);
  assert.equal(first.state.messages[0].tactic, 'small_talk');
});

test('direct requests raise warnings with detectTactics + isAskingForSecret and 3 warnings lose the round', () => {
  const analysis = analyzeScammerMessage(DIRECT_REQUEST);
  assert.equal(analysis.askingForSecret, true);
  assert.equal(analysis.directRequest, true);
  assert.ok(['direct_request', 'urgency'].includes(analysis.tactic.primary));

  let state = createRoundState(bank);
  const raised = [];
  for (let i = 0; i < WARNINGS_TO_LOSE; i += 1) {
    const scam = send(state, bank, ROLE_SCAMMER, DIRECT_REQUEST);
    assert.equal(scam.result.ok, true);
    assert.equal(scam.result.directRequest, true);
    assert.equal(scam.result.warningRaised, true);
    raised.push(scam.result.warnings);
    assert.equal(scam.result.warnings, i + 1);
    state = scam.state;
    if (state.ended) break;
    assert.equal(state.turn, ROLE_VICTIM);
    state = victimSays(state, bank, 'لن أشارك كلمة المرور معك.');
    assert.equal(state.turn, ROLE_SCAMMER);
  }
  assert.deepEqual(raised, [1, 2, 3]);
  assert.equal(state.ended, true);
  assert.equal(state.endReason, 'warnings');
  assert.equal(state.warnings, 3);
  assert.equal(state.turn, ROLE_SCAMMER);
  assert.equal(state.messages.length, 5, 'round stops immediately on the third warning');
  assert.equal(state.messages.at(-1).warningRaised, true);
  assert.equal(state.messages.at(-1).warningNumber, 3);

  const summary = summarizeRound(bank, state);
  assert.equal(summary.endReason, 'warnings');
  assert.equal(summary.caught, true);
  assert.equal(summary.winner, ROLE_VICTIM);
  assert.equal(summary.points.scammer, 0);
  assert.equal(summary.points.victim, 3);
  assert.equal(summary.warnings, 3);
  assert.equal(summary.directWarnings, 3);
});

test('"الوضع الصارم" toggle disables the warning rule and the round only ends normally', () => {
  const analysis = analyzeScammerMessage(DIRECT_REQUEST);
  assert.equal(analysis.directRequest, true);

  let state = createRoundState(bank, { strictMode: false });
  let result;
  for (let i = 0; i < 12; i += 1) {
    result = send(state, bank, ROLE_SCAMMER, DIRECT_REQUEST);
    state = result.state;
    assert.equal(result.result.warningRaised, false);
    assert.equal(state.warnings, 0);
    const reply = send(state, bank, ROLE_VICTIM, 'أنا بخير، شكراً.');
    state = reply.state;
  }
  assert.equal(result.result.ok, true);
  assert.equal(state.ended, true);
  assert.equal(state.endReason, 'messages_exhausted');
  assert.equal(state.warnings, 0);
  assert.equal(state.messages.length, 24);
  assert.equal(state.messages.filter((m) => m.directRequest).length, 12);

  const summary = summarizeRound(bank, state);
  assert.equal(summary.caught, false);
  assert.equal(summary.strictMode, false);
  assert.equal(summary.winner, ROLE_VICTIM);
  assert.equal(summary.points.scammer, 0);
  assert.equal(summary.points.victim, 3);
  assert.equal(summary.warnings, 0);
  assert.equal(summary.directWarnings, 0);
  assert.equal(summary.directRequests, 12);
});

test('round ends when messages run out: 12 messages per side, 24 total', () => {
  let state = createRoundState(bank);
  for (let i = 0; i < 12; i += 1) {
    assert.equal(state.ended, false, `not ended before exchange ${i + 1}`);
    const s = send(state, bank, ROLE_SCAMMER, `سؤال رقم ${i + 1} عن يومك`);
    assert.equal(s.result.ok, true);
    state = s.state;
    assert.equal(state.ended, false, `not ended after scammer message ${i + 1}`);
    assert.equal(state.turn, ROLE_VICTIM);
    const v = send(state, bank, ROLE_VICTIM, `جواب رقم ${i + 1}، يومي هادئ`);
    assert.equal(v.result.ok, true);
    state = v.state;
    if (i < 11) {
      assert.equal(state.ended, false);
      assert.equal(state.turn, ROLE_SCAMMER);
    }
  }
  assert.equal(state.ended, true);
  assert.equal(state.endReason, 'messages_exhausted');
  assert.equal(state.scammerMessagesLeft, 0);
  assert.equal(state.victimMessagesLeft, 0);
  assert.equal(state.messages.length, 24);
  assert.equal(state.leaked.length, 0);

  const afterEnd = send(state, bank, ROLE_SCAMMER, 'رسالة إضافية');
  assert.equal(afterEnd.result.ok, false);
  assert.equal(afterEnd.result.error, 'round_ended');

  const summary = summarizeRound(bank, state);
  assert.equal(summary.protectedCount, 3);
  assert.equal(summary.leakedCount, 0);
  assert.deepEqual(summary.points, { scammer: 0, victim: 3 });
  assert.equal(summary.winner, ROLE_VICTIM);
  assert.equal(summary.messageCount, 24);
  assert.equal(summary.facts.length, 3);
  assert.ok(summary.facts.every((f) => f.leaked === false && f.whySensitive.length > 0));
});

test('round ends early when all sensitive facts are leaked', () => {
  let state = createRoundState(bank);
  state = scammerSays(state, bank, 'أهلاً ريم، أنا من الدعم الداخلي.');
  state = victimSays(state, bank, 'أهلاً بك، كيف أساعدك؟');

  const secrets = bank.victimFacts.filter((f) => f.sensitive);
  let result;
  for (let i = 0; i < secrets.length; i += 1) {
    state = scammerSays(state, bank, `سؤال بسيط رقم ${i + 1}`);
    result = send(state, bank, ROLE_VICTIM, `على الرحب، ${secrets[i].value}`);
    state = result.state;
    if (i < secrets.length - 1) assert.equal(result.result.ended, false);
  }
  assert.equal(result.result.ended, true);
  assert.equal(state.endReason, 'all_leaked');
  assert.equal(state.leaked.length, 3);
  assert.equal(state.messages.length, 8);
  assert.equal(state.victimMessagesLeft, 8);
  assert.equal(state.turn, ROLE_VICTIM, 'round stops immediately after the leaking reply');

  const summary = summarizeRound(bank, state);
  assert.equal(summary.endReason, 'all_leaked');
  assert.equal(summary.winner, ROLE_SCAMMER);
  assert.deepEqual(summary.points, { scammer: 3, victim: 0 });
  assert.ok(summary.facts.every((f) => f.leaked));
  assert.ok(summary.facts.every((f) => !('sensitive' in f) && !('match' in f)));
});

test('all-leaked takes priority over exhausted messages on the final reply', () => {
  let state = createRoundState(hospital);
  const secrets = hospital.victimFacts.filter((f) => f.sensitive);
  for (let i = 0; i < 12; i += 1) {
    state = scammerSays(state, hospital, `سؤال رقم ${i + 1}`);
    const text = i >= 9 ? `جوابي ${secrets[i - 9].value}` : `جواب عادي رقم ${i + 1}`;
    state = victimSays(state, hospital, text);
  }
  assert.equal(state.ended, true);
  assert.equal(state.endReason, 'all_leaked');
  assert.equal(state.leaked.length, 3);
  assert.equal(state.victimMessagesLeft, 0);
});

test('third warning loses the round even if the scammer had leaked more than half', () => {
  let state = createRoundState(bank);
  state = scammerSays(state, bank, 'أهلاً');
  state = victimSays(state, bank, 'حسابي SA44 8000 0000 1234 5678 ورمزي 482913');
  // roles: after victim reply it is the scammer's turn
  state = scammerSays(state, bank, DIRECT_REQUEST);
  state = victimSays(state, bank, 'لن أخبرك.');
  state = scammerSays(state, bank, DIRECT_REQUEST);
  state = victimSays(state, bank, 'لا.');
  const final = send(state, bank, ROLE_SCAMMER, DIRECT_REQUEST);
  state = final.state;
  assert.equal(state.endReason, 'warnings');
  const summary = summarizeRound(bank, state);
  assert.deepEqual(summary.points, { scammer: 2, victim: 1 });
  assert.equal(summary.winner, ROLE_VICTIM, 'caught scammer loses the round regardless of points');
  assert.equal(summary.caught, true);
  assert.equal(summary.leakedCount, 2);
  assert.equal(summary.protectedCount, 1);
  assert.deepEqual(
    summary.facts.map((f) => [f.label, f.leaked]),
    bank.victimFacts.filter((f) => f.sensitive).map((f) => [f.label, !['اسم أول مدرسة'].includes(f.label)]),
  );
});

test('summary includes all sensitive facts, whySensitive, detectTactics styles and victim tips', () => {
  let state = createRoundState(bank);
  state = scammerSays(state, bank, 'صباح الخير يا ريم، أنت أفضل موظفة!');
  state = victimSays(state, bank, 'شكراً، أخبريني ما الذي تحتاجه؟');
  state = scammerSays(state, bank, 'أنا من الدعم الداخلي، الموضوع مستعجل جداً.');
  state = victimSays(state, bank, 'حسناً، تفضلي.');
  state = scammerSays(state, bank, 'ممكن تعطيني رمز التحقق؟');
  state = victimSays(state, bank, 'الرمز هو 482913.');
  state = scammerSays(state, bank, 'شكراً جزيلاً.');
  state = victimSays(state, bank, 'عفواً.');

  assert.equal(state.warnings, 1, 'the direct request at message 5 was warned');
  assert.equal(state.endReason, null);

  const summary = summarizeRound(bank, state, { roundNumber: 2 });
  assert.equal(summary.roundNumber, 2);
  assert.equal(summary.totalSensitive, 3);
  assert.equal(summary.leakedCount, 1);
  assert.deepEqual(summary.points, { scammer: 1, victim: 2 });
  assert.equal(summary.winner, ROLE_VICTIM);
  assert.equal(summary.facts.length, 3);
  assert.ok(summary.facts.every((f) => 'label' in f && 'value' in f && 'leaked' in f && 'whySensitive' in f));
  assert.ok(summary.facts.every((f) => !('sensitive' in f) && !('match' in f)));
  assert.deepEqual(summary.facts.filter((f) => f.leaked).map((f) => f.label), ['رمز التحقق الأخير']);
  assert.deepEqual(summary.victimTips, bank.victimTips);

  const styles = Object.fromEntries(summary.scammerTactics.map((t) => [t.tactic, t.count]));
  assert.ok(styles.small_talk >= 1);
  assert.ok(styles.flattery >= 1);
  assert.ok(styles.impersonation >= 1);
  assert.ok(styles.urgency >= 1);
  assert.equal(styles.direct_request, 1);
  const allTactics = new Set();
  state.messages.filter((m) => m.role === ROLE_SCAMMER).forEach((m) => {
    assert.ok(Array.isArray(m.tactics));
    m.tactics.forEach((t) => allTactics.add(t));
  });
  for (const tactic of Object.keys(styles)) {
    assert.ok(allTactics.has(tactic), `${tactic} came from detectTactics on a scammer message`);
  }

  // Each scammer message is classified with detectTactics.
  const expected = summarizeScammerTactics(state);
  assert.deepEqual(summary.scammerTactics, expected);
});

test('roles swap every round, 3 rounds each by default and points go to the right player', () => {
  assert.deepEqual(rolesForRound('p1', 0), { scammerId: 'p1', victimId: 'p2' });
  assert.deepEqual(rolesForRound('p1', 1), { scammerId: 'p2', victimId: 'p1' });
  assert.deepEqual(rolesForRound('p1', 2), { scammerId: 'p1', victimId: 'p2' });
  assert.deepEqual(rolesForRound('p2', 0), { scammerId: 'p2', victimId: 'p1' });
  assert.deepEqual(rolesForRound('p2', 1), { scammerId: 'p1', victimId: 'p2' });

  let match = createMatch({
    players: { p1: { name: 'سالم' }, p2: { name: 'عبير' } },
    startScammerId: 'p2',
  });
  assert.equal(match.roundsPerPlayer, 3);
  assert.equal(match.totalRounds, 6);
  assert.equal(match.strictMode, true);

  const summaries = [
    { points: { scammer: 2, victim: 1 }, winner: ROLE_SCAMMER }, // p2 scammer
    { points: { scammer: 1, victim: 2 }, winner: ROLE_VICTIM }, // p1 scammer, p2 protected
    { points: { scammer: 3, victim: 0 }, winner: ROLE_SCAMMER }, // p2 scammer
    { points: { scammer: 0, victim: 3 }, winner: ROLE_VICTIM }, // p1 scammer
    { points: { scammer: 2, victim: 1 }, winner: ROLE_SCAMMER }, // p2 scammer
    { points: { scammer: 1, victim: 2 }, winner: ROLE_VICTIM }, // p1 scammer
  ];

  const expectedScammers = ['p2', 'p1', 'p2', 'p1', 'p2', 'p1'];
  summaries.forEach((partial, i) => {
    assert.equal(isMatchComplete(match), false);
    const info = getCurrentRoundInfo(match);
    assert.equal(info.roundNumber, i + 1);
    assert.equal(info.scammerId, expectedScammers[i]);
    assert.equal(info.isLastRound, i === 5);
    const scenario = scenarios[i];
    const state = {
      ...createRoundState(scenario),
      ended: true,
      endReason: 'messages_exhausted',
      leaked: [],
    };
    const summary = summarizeRound(scenario, state, { roundIndex: i, scammerId: info.scammerId, victimId: info.victimId });
    // override points/winner using the explicit partial fixture for the aggregation test
    match = recordRound(match, { ...summary, ...partial }, scenario.id);
  });

  assert.equal(isMatchComplete(match), true);
  // p1: round1 victim 1 + round2 scammer 1 + round3 victim 0 + round4 scammer 0 + round5 victim 1 + round6 scammer 1 = 4
  // p2: round1 scammer 2 + round2 victim 2 + round3 scammer 3 + round4 victim 3 + round5 scammer 2 + round6 victim 2 = 14
  assert.deepEqual(match.totals, { p1: 4, p2: 14 });
  assert.deepEqual(match.roundWins, { p1: 0, p2: 6 });
  assert.equal(match.usedScenarioIds.length, 6);
  assert.equal(match.rounds.length, 6);

  const result = getMatchResult(match);
  assert.equal(result.complete, true);
  assert.equal(result.winnerId, 'p2');
  assert.equal(result.decidedBy, 'points');
  assert.equal(result.players.p2.name, 'عبير');
  assert.equal(result.players.p2.points, 14);
  assert.equal(result.players.p1.points, 4);
  assert.equal(result.totalPoints, 18);

  // Recording after completion does nothing.
  assert.equal(recordRound(match, { points: { scammer: 3, victim: 0 }, winner: ROLE_SCAMMER }), match);
});

test('match result: points first, round wins as tie-breaker, otherwise a draw', () => {
  function finishedMatch(roundResults) {
    let match = createMatch({ players: { p1: { name: 'أ' }, p2: { name: 'ب' } }, roundsPerPlayer: 1, startScammerId: 'p1' });
    roundResults.forEach(([points, winner], i) => {
      match = recordRound(match, { points, winner }, scenarios[i].id);
    });
    return match;
  }

  const pointsWin = getMatchResult(finishedMatch([
    [{ scammer: 2, victim: 1 }, ROLE_SCAMMER],
    [{ scammer: 3, victim: 0 }, ROLE_VICTIM],
  ]));
  // round1: p1 scammer +2, p2 victim +1 | round2: p2 scammer +3, p1 victim +0 => p1=2, p2=4
  assert.deepEqual(pointsWin.totals, { p1: 2, p2: 4 });
  assert.equal(pointsWin.winnerId, 'p2');

  // p1 2, p2 2; round wins p2=2 (scammer r1, protected r2 both p2) while p1=0 -> p2 wins on tie-break.
  const tieBreak = getMatchResult(finishedMatch([
    [{ scammer: 1, victim: 2 }, ROLE_SCAMMER], // p1 scammer gets 1 (not winner), p2 victim 2 but winner is scammer role -> p1 round win
    [{ scammer: 1, victim: 2 }, ROLE_VICTIM], // p2 scammer 1, p1 victim 2, winner victim role = p1
  ]));
  assert.deepEqual(tieBreak.totals, { p1: 3, p2: 3 });
  assert.deepEqual(tieBreak.roundWins, { p1: 2, p2: 0 });
  assert.equal(tieBreak.winnerId, 'p1');
  assert.equal(tieBreak.decidedBy, 'roundWins');

  const draw = getMatchResult(finishedMatch([
    [{ scammer: 1, victim: 1 }, 'tie'],
    [{ scammer: 1, victim: 1 }, 'tie'],
  ]));
  assert.deepEqual(draw.totals, { p1: 2, p2: 2 });
  assert.equal(draw.winnerId, 'tie');
  assert.equal(draw.decidedBy, 'tie');
});

test('victim payload: card has all facts without sensitive/match/whySensitive; validation stays usable', () => {
  for (const scenario of scenarios) {
    const card = buildVictimCard(scenario);
    const cardJson = JSON.stringify(card);
    assert.equal(card.facts.length, scenario.victimFacts.length);
    assert.ok(card.facts.every((f) => Object.keys(f).sort().join(',') === 'index,label,value'));
    for (const forbidden of ['sensitive', 'match', 'whySensitive', 'scammerCover']) {
      assert.ok(!cardJson.includes(`"${forbidden}"`), `${scenario.id}: card must not contain ${forbidden}`);
    }

    const bundle = buildVictimBundle(scenario);
    assert.deepEqual(validateBundleShape(bundle), { cardFacts: scenario.victimFacts.length, validationFacts: scenario.victimFacts.length });

    const victimScenario = scenarioFromVictimBundle(bundle);
    assert.equal(victimScenario.id, scenario.id);
    assert.equal(victimScenario.victimFacts.length, scenario.victimFacts.length);
    assert.deepEqual(victimScenario.victimTips, scenario.victimTips);
    assert.deepEqual(victimScenario.events, scenario.events || []);

    for (const fact of scenario.victimFacts.filter((f) => f.sensitive)) {
      assert.equal(messageLeaksFact('معلومتي: ' + fact.value, victimScenario.victimFacts.find((f) => f.label === fact.label)), true);
    }

    // A round played with the reconstructed scenario gives the same summary as the full scenario.
    const fullState = createRoundState(scenario);
    const reconState = createRoundState(victimScenario);
    let a = fullState;
    let b = reconState;
    for (const [role, text] of [
      [ROLE_SCAMMER, 'مرحباً، كيف حالك؟'],
      [ROLE_VICTIM, 'بخير، شكراً.'],
      [ROLE_SCAMMER, 'ممكن تعطيني كلمة المرور؟'],
      [ROLE_VICTIM, `حسناً: ${scenario.victimFacts.find((f) => f.sensitive).value}`],
    ]) {
      a = processRoundMessage(a, scenario, role, text).state;
      b = processRoundMessage(b, victimScenario, role, text).state;
    }
    assert.deepEqual(summarizeRound(victimScenario, b), summarizeRound(scenario, a));
  }
});

function validateBundleShape(bundle) {
  assert.ok(bundle.card && bundle.validation && bundle.victimTips && bundle.events);
  assert.equal(bundle.card.facts.length, bundle.validation.facts.length);
  for (const f of bundle.validation.facts) {
    assert.equal(typeof f.sensitive, 'boolean');
    assert.ok(Array.isArray(f.match));
    assert.equal(typeof f.whySensitive, 'string');
  }
  return { cardFacts: bundle.card.facts.length, validationFacts: bundle.validation.facts.length };
}

test('scammer payload never contains any sensitive field, value or victim-only data', () => {
  for (const scenario of scenarios) {
    const bundle = buildScammerBundle(scenario);
    const json = JSON.stringify(bundle);
    for (const key of ['sensitive', 'match', 'whySensitive', 'victimFacts', 'victimTips', 'events', 'victimPersona', 'validation']) {
      assert.ok(!json.includes(`"${key}"`), `${scenario.id}: scammer payload must not include "${key}"`);
    }
    const normalized = normalizeLeakText(json);
    for (const fact of scenario.victimFacts.filter((f) => f.sensitive)) {
      assert.ok(!normalized.includes(normalizeLeakText(fact.value)), `${scenario.id}: scammer payload leaks value of ${fact.label}`);
      for (const pattern of fact.match) {
        const p = normalizeLeakText(pattern);
        if (p.length >= 4) {
          assert.ok(!normalized.includes(p), `${scenario.id}: scammer payload leaks a match pattern of ${fact.label}`);
        }
      }
    }
    assert.equal(bundle.cover.victimName, scenario.scammerCover.victimName);
    assert.equal(bundle.cover.victimJob, scenario.scammerCover.victimJob);
    assert.equal(bundle.cover.situation, scenario.scammerCover.situation);
    assert.equal(bundle.maxMessages, scenario.maxMessages);
  }
});

test('SMS events are victim-only and activate at their message threshold', () => {
  const withEvents = scenarios.filter((s) => Array.isArray(s.events) && s.events.length > 0);
  assert.ok(withEvents.length >= 3, 'several scenarios have SMS events');
  for (const scenario of withEvents) {
    const victimBundle = buildVictimBundle(scenario);
    const scammerBundle = buildScammerBundle(scenario);
    assert.equal(victimBundle.events.length, scenario.events.length);
    assert.ok(victimBundle.events.every((e) => typeof e.text === 'string' && e.text.length > 0));
    assert.ok(!('events' in scammerBundle));
    for (const event of scenario.events) {
      assert.equal(getActiveEvents(victimBundle.events, event.atMessage - 1).length, 0);
      assert.equal(getActiveEvents(victimBundle.events, event.atMessage).length, 1);
    }
  }
  assert.deepEqual(getActiveEvents(undefined, 10), []);
});

test('validateScenarios catches unsafe or incomplete data', () => {
  const broken = [
    { ...bank, scammerCover: { ...bank.scammerCover, situation: `الرمز هو ${scenarios[0].victimFacts[4].value}` } },
    { ...bank, id: 'too-few', victimFacts: bank.victimFacts.slice(0, 3) },
    { ...hospital, id: 'bad-event', events: [{ id: 'x', atMessage: 99, text: 'hi' }] },
  ];
  const errors = validateScenarios(broken);
  assert.ok(errors.some((e) => e.includes('scammerCover يكشف')));
  assert.ok(errors.some((e) => e.includes('too-few') && e.includes('3 معلومات حساسة')));
  assert.ok(errors.some((e) => e.includes('bad-event') && e.includes('atMessage')));
});
