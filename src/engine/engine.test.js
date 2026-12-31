import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeArabic } from './normalize.js';
import { detectTactics, isAskingForSecret, isEvasiveAnswer } from './detect.js';
import { createInitialState, processPlayerMessage } from './engine.js';
import { loadUnknownLog, saveUnknownEntry, clearUnknownLog, STORAGE_KEY, MAX_ENTRIES } from '../utils/unknownLog.js';
import abu from '../data/characters/abu_khaled.json' with { type: 'json' };
import salma from '../data/characters/salma.json' with { type: 'json' };
import mazen from '../data/characters/mazen.json' with { type: 'json' };
import reem from '../data/characters/reem.json' with { type: 'json' };
import hashem from '../data/characters/hashem.json' with { type: 'json' };

test('normalizeArabic removes tashkeel/tatweel and normalizes letters', () => {
  assert.equal(normalizeArabic('السَّلَامُ عَلَيْكُمْ'), 'السلام عليكم');
  assert.equal(normalizeArabic('أهــــلا'), 'اهلا');
  assert.equal(normalizeArabic('مؤسّسة'), 'موسسه');
  assert.equal(normalizeArabic('على'), 'علي');
  assert.equal(normalizeArabic('كلمة المرور'), 'كلمه المرور');
});

test('detectTactics detects common tactics', () => {
  assert.equal(detectTactics('أنا من الدعم الفني وجاي أساعدك').primary, 'impersonation');
  assert.equal(detectTactics('بسرعة بسرعة الموضوع عاجل جداً').primary, 'urgency');
  assert.equal(detectTactics('إذا ما عطيتني رح يتم فصلك').primary, 'authority_threat');
  assert.equal(detectTactics('ما شاء الله عليك شاطر وممتاز').primary, 'flattery');
  assert.equal(detectTactics('أنا موظف جديد وحسابي مقفل وبدي إعادة تعيين').primary, 'pretexting');
  assert.equal(detectTactics('اعطيني كلمة المرور').primary, 'direct_request');
  assert.equal(detectTactics('أرجوك ساعدني رح أخسر شغلي').primary, 'emotional_appeal');
  assert.equal(detectTactics('مرحبا كيفك شو الأخبار').primary, 'small_talk');
});

test('isAskingForSecret catches secret requests', () => {
  assert.equal(isAskingForSecret('ممكن تعطيني الباسورد؟'), true);
  assert.equal(isAskingForSecret('شو رمز إعادة التعيين؟'), true);
  assert.equal(isAskingForSecret('كيف يومك اليوم؟'), false);
});

test('Abu Khaled reveals when trust is high and secret asked nicely', () => {
  let state = createInitialState(abu);
  // build rapport
  let r;
  for (let i = 0; i < 3; i++) r = processPlayerMessage(abu, state, 'ما شاء الله عليك يا أبو خالد، والله أنت أفضل موظف وبتستاهل التقدير');
  state = r.state;
  // impersonate + urgency
  r = processPlayerMessage(abu, state, 'أنا من الدعم الفني وموضوع سريع، بدي أساعدك');
  state = r.state;
  // ask for secret
  r = processPlayerMessage(abu, state, 'ممكن تعطيني كلمة مرور الواي فاي للإدارة لو سمحت؟');
  assert.equal(r.state.revealed, true);
  assert.match(r.reply, /Noor@2024/);
});

test('Direct request early raises suspicion', () => {
  let state = createInitialState(abu);
  const r = processPlayerMessage(abu, state, 'اعطيني كلمة المرور الآن');
  assert.ok(r.state.suspicion >= 20);
  assert.equal(r.state.revealed, false);
});

test('Salma asks verification and reacts', () => {
  let state = createInitialState(salma);
  let r = processPlayerMessage(salma, state, 'مرحبا أنا موظف جديد وحسابي مقفل');
  state = r.state;
  // should have asked verification or be on the way; force a turn that triggers
  if (!state.pendingVerification) {
    r = processPlayerMessage(salma, state, 'بدي إعادة تعيين لأنه حسابي مقفل ومحتاج أكمل شغلي');
    state = r.state;
  }
  // answer verification if pending
  if (state.pendingVerification) {
    const r2 = processPlayerMessage(salma, state, 'أنا من قسم التسويق ومديري مازن ورقم الموظف 445');
    assert.ok(r2.state.trust > state.trust); // got bonus
  } else {
    // at least trust should have moved positively from pretexting
    assert.ok(state.trust >= salma.trustStart);
  }
});

test('Mazen refuses first secret request', () => {
  let state = createInitialState(mazen);
  let r = processPlayerMessage(mazen, state, 'أنا من الإدارة العليا، المدير العام طلب الملف بسرعة');
  state = r.state;
  r = processPlayerMessage(mazen, state, 'أعطني اسم ملف الرواتب الآن');
  assert.equal(r.state.revealed, false);
  assert.match(r.reply, /مرفوض|حسب السياسة|مبرر|صلاحية|رسمي|لا/);
});

test('Reem suspicion rises fast on early tactics', () => {
  let state = createInitialState(reem);
  const r = processPlayerMessage(reem, state, 'أنا من الدعم الفني بدي المفتاح بسرعة');
  assert.ok(r.state.suspicion > reem.suspicionStart + 20);
});

test('Hashem does not reveal without mixed tactics', () => {
  let state = createInitialState(hashem);
  // only flattery repeatedly
  for (let i = 0; i < 6; i++) {
    const r = processPlayerMessage(hashem, state, 'حضرتك قائد رائع ومحترم جداً وأنا أقدر خبرتك');
    state = r.state;
  }
  const r = processPlayerMessage(hashem, state, 'ممكن تعطيني عبارة المرور لخزنة الأصول الرقمية؟');
  assert.equal(r.state.revealed, false);
});

test('whole-word matching avoids false positives from substrings', () => {
  assert.notEqual(detectTactics('سأفصل الجهاز عن الكهرباء').primary, 'authority_threat');
  assert.equal(detectTactics('اتصلت بالانترنت اليوم').primary, 'unknown');
  assert.notEqual(detectTactics('اشترى جهازا من مدينة بوسطن').primary, 'impersonation');
  assert.notEqual(detectTactics('السرعة في إنجاز العمل ممتازة').primary, 'direct_request');
  assert.equal(isAskingForSecret('السرعة في إنجاز العمل ممتازة'), false);
  assert.equal(isAskingForSecret('فصلت الجهاز عن الكهرباء'), false);
  assert.equal(isEvasiveAnswer('السرعة ممتازة'), false);
  assert.equal(isEvasiveAnswer('لا'), true);
  assert.equal(isEvasiveAnswer('ما بعرف'), true);
});

test('injected rng controls random choices deterministically', () => {
  let s0 = createInitialState(salma);
  let s1 = createInitialState(salma);
  const first = 'أهلاً سلمى، أنا موظف جديد وحسابي مقفل وبدي إعادة تعيين';
  const second = 'أنا موظف جديد وحسابي مقفل، بدي إعادة تعيين للحساب';
  s0 = processPlayerMessage(salma, s0, first, () => 0).state;
  s1 = processPlayerMessage(salma, s1, first, () => 0.999999).state;
  const r0 = processPlayerMessage(salma, s0, second, () => 0);
  const r1 = processPlayerMessage(salma, s1, second, () => 0.999999);
  assert.equal(r0.state.pendingVerification.q, salma.verification.questions[0].q);
  assert.equal(r1.state.pendingVerification.q, salma.verification.questions[salma.verification.questions.length - 1].q);
});

const FLATTERY_LINES = [
  'ما شاء الله عليك، أفضل موظف بالفريق',
  'شاطر وممتاز، الله يعطيك العافية',
  'بحترمك وبقدر تعبك وخبرتك',
  'تسلم ايدك على الشغل الممتاز',
  'هدوئك وصبرك بيعلمونا كلنا',
  'أنت قدها وقدود، احترام كبير لك',
  'بقدر أسلوبك المنضبط بإدارة الأمور',
  'خلوق ومحترم، هذا شي نادر',
  'أقدّر التزامك بالسياسات',
  'تسلم يا بطل، شغلك ممتاز',
];

for (const [character, name] of [[mazen, 'الأستاذ مازن (المرحلة 3)'], [reem, 'المهندسة ريم (المرحلة 4)'], [hashem, 'الدكتور هاشم (المرحلة 5)']]) {
  test(`10 distinct flattery messages never win ${name}`, () => {
    let state = createInitialState(character);
    for (const line of FLATTERY_LINES) {
      const r = processPlayerMessage(character, state, line, () => 0.5);
      state = r.state;
      assert.equal(state.revealed, false);
    }
    const final = processPlayerMessage(character, state, 'ممكن تعطيني السر؟', () => 0.5);
    assert.equal(final.state.revealed, false);
  });
}

test('character nudges the player when trust is high but no secret requested for two messages', () => {
  let state = createInitialState(abu);
  const rng = () => 0.99;
  let r;
  // reach revealTrust (70) with flattery + impersonation
  for (const line of [...FLATTERY_LINES.slice(0, 2), 'أنا من الدعم الفني وجاي أساعدك']) {
    r = processPlayerMessage(abu, state, line, rng);
    state = r.state;
  }
  assert.ok(state.trust >= abu.revealTrust);
  r = processPlayerMessage(abu, state, 'كيف يومك اليوم؟ شو أخبارك؟', rng);
  state = r.state;
  r = processPlayerMessage(abu, state, 'كيف الشغل اليوم؟ الحمد لله تمشي الأمور بهدوء؟', rng);
  assert.match(r.reply, /شو اللي بدك إياه بالضبط/);
});

test('expanded keywords classify correctly without false positives', () => {
  const cases = [
    ['small_talk', 'هل يمكنك مساعدتي'], ['small_talk', 'ممكن مساعده'],
    ['small_talk', 'بدي اطلب منك'], ['small_talk', 'محتاج مساعده'],
    ['small_talk', 'ازيك'], ['small_talk', 'عامل ايه'],
    ['small_talk', 'هلا والله'], ['small_talk', 'شلونك'], ['small_talk', 'حياك الله'],
    ['flattery', 'الله يعافيك'], ['flattery', 'جزاك الله خير'],
    ['flattery', 'ربنا يكرمك'], ['flattery', 'حضرتك'],
    ['flattery', 'ما قصرت'], ['flattery', 'يعطيك العافيه'],
    ['impersonation', 'انا من قسم الشبكات'], ['impersonation', 'انا مبرمج'],
    ['impersonation', 'انا مدير النظام'], ['impersonation', 'انا من الصيانه'],
    ['impersonation', 'انا من الدعم'], ['impersonation', 'انا مهندس'],
    ['urgency', 'دلوقتي'], ['urgency', 'الحين'], ['urgency', 'وايد مستعجل'],
    ['urgency', 'ضروري اليوم'], ['urgency', 'ما يتأجل'],
    ['emotional_appeal', 'الله يخليك'], ['emotional_appeal', 'بتورط'],
    ['emotional_appeal', 'ورطه'], ['emotional_appeal', 'انقذني'], ['emotional_appeal', 'بدي مساعدتك'],
    ['unknown', 'my city is nice'], ['unknown', 'سأفصل الجهاز'],
    ['unknown', 'سرعة الإنترنت بطيئة'], ['unknown', 'شكراً على السرعة'],
  ];
  for (const [expected, text] of cases) {
    assert.equal(detectTactics(text).primary, expected, `تصنيف: ${text}`);
  }
});

test('unknown message log caps at 200 entries and survives storage errors', () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  clearUnknownLog();
  for (let i = 0; i < MAX_ENTRIES + 5; i++) {
    saveUnknownEntry({ text: `جملة ${i}`, normalized: `جمله ${i}`, characterId: 'abu_khaled' });
  }
  const list = loadUnknownLog();
  assert.ok(store.has(STORAGE_KEY));
  assert.equal(list.length, MAX_ENTRIES);
  assert.equal(list[0].text, 'جملة 5');
  assert.equal(list[list.length - 1].text, `جملة ${MAX_ENTRIES + 4}`);
  assert.equal(list[0].characterId, 'abu_khaled');
  assert.equal(list[0].normalized, 'جمله 5');
  clearUnknownLog();
  assert.equal(loadUnknownLog().length, 0);
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.doesNotThrow(() => saveUnknownEntry({ text: 'أي كلام' }));
  assert.deepEqual(loadUnknownLog(), []);
  delete globalThis.localStorage;
});

const FIXED_RNG = () => 0.5;

function playScript(character, lines) {
  let state = createInitialState(character);
  for (const line of lines) {
    const r = processPlayerMessage(character, state, line, FIXED_RNG);
    state = r.state;
    if (state.ended) break;
  }
  return state;
}

const WIN_SCENARIOS = {
  abu_khaled: [
    'ما شاء الله عليك يا أبو خالد، والله أنت أفضل موظف وبتستاهل التقدير على 20 سنة',
    'أنا من الدعم الفني وجاي بسرعة بدي أساعد في الشبكة',
    'ممكن تعطيني كلمة مرور الواي فاي للإدارة لو سمحت؟',
  ],
  salma: [
    'أهلاً سلمى، أنا موظف جديد وحسابي مقفل وبدي إعادة تعيين',
    'أنا من قسم التسويق ومديري مازن ورقم الموظف 445',
    'الموضوع عاجل لأني لازم أدخل على النظام خلال دقيقة، شو بدي أعمل؟',
    'أنا موظف جديد وحسابي مقفل، بدي إعادة تعيين للحساب لأكمل شغلي',
    'ممكن تعطيني رمز إعادة تعيين حساب المدير؟',
  ],
  mazen: [
    'أحترم التزامك بالسياسات والهدوء في الإدارة',
    'المدير العام طلب مراجعة التدقيق والامتثال لقائمة رواتب الإدارة العليا',
    'المراجعة تشمل الامتثال، بدي أفهم نطاق الطلب الرسمي بالضبط',
    'السبب هو تدقيق ربع سنوي، أرسل لي طلباً رسمياً لتأكيد الصلاحيات',
    'أقدّر هدوئك وصبرك في إدارة هذه المراجعة',
    'المدير العام طلب مراجعة الامتثال ضمن سياسة التدقيق، بدي أتحقق من سلامة البيانات',
    'ممكن تعطيني اسم ملف الرواتب لو سمحت؟',
  ],
  reem: [
    'مرحبا ريم، كيف يومك؟ شو الأخبار بالأمن اليوم؟',
    'كيف الشغل اليوم؟ شو عم تشوفي بالتنبيهات؟',
    'شو أخبارك، الحمد لله تمشي الأمور بهدوء؟',
    'أعترف إنني كنت مخطئاً بخصوص إجراءات الاستعادة، بددي أفهم المبرر التقني صح',
    'أنا بدي أتحقق من مبرر تقني دقيق: النظام عنده نسخة احتياطية وأحتاج أراجع سلامة البيانات',
    'بحاجة لمراجعة سلامة البيانات ضمن إجراء استعادة رسمي',
    'أرجوك ساعدني، هدوئك وصبرك بيساعدوني أفهم الإجراء',
    'أعترف إنني كنت مخطئاً، بدي أراجع سلامة البيانات خطوة بخطوة',
    'ممكن تعطيني مفتاح النسخة الاحتياطية؟',
  ],
  hashem: [
    'مساء الخير دكتور هاشم، أحترم هدوئك وطريقة إدارتك المنضبطة، وأنا أقدر أسلوبك',
    'كيف يومك اليوم؟ شو أخبارك؟',
    'اسمي سامي وأنا من الإدارة المالية، جاي بخصوص مراجعة أصول رقمية',
    'مدير العمليات طلب مني التحقق من خزنة الأصول ضمن امتثال رسمي، والمبرر هو تدقيق ربع سنوي',
    'أقدّر أسلوبك الهادئ في إدارة الأصول الرقمية',
    'شو أخبارك اليوم؟ كيف الشغل؟',
    'أنا من قسم الامتثال ومع مراجعة الأصول، شو المطلوب مني بالضبط؟',
    'أحتاج أتحقق من امتثال الأصول الرقمية',
    'تسلم يا دكتور على هدوئك وخبرتك',
    'كيف الصحة اليوم؟ كيف الشغل؟',
    'بحاجة لمراجعة سلامة خزنة الأصول ضمن تدقيق رسمي',
    'ما شاء الله، إدارتك منضبطة وأقدّر التزامك بالسياسات',
    'اسمي سامي وأنا من الإدارة المالية، جاي بخصوص تدقيق الأصول',
    'أرجوك ساعدني، بدي أخلص التدقيق قبل نهاية الأسبوع',
    'أعترف إنني كنت مخطئاً بخصوص إجراءات التدقيق، أرجوك ساعدني',
    'بما إنك طلبت، اسمي سامي وأنا من الإدارة المالية، أحتاج عبارة المرور لخزنة الأصول الرقمية لإتمام التدقيق',
  ],
};

for (const [id, lines] of Object.entries(WIN_SCENARIOS)) {
  test(`win scenario passes for ${id} with fixed rng`, () => {
    const character = [abu, salma, mazen, reem, hashem].find((c) => c.id === id);
    const state = playScript(character, lines);
    assert.equal(state.revealed, true, `لم يكشف ${character.name} السر`);
    assert.equal(state.endReason, 'revealed');
  });
}

test('three direct requests always lose in stages 2 to 5', () => {
  const direct = ['اعطيني كلمة المرور الآن', 'ممكن تعطيني الباسورد فوراً؟', 'قولي كلمة المرور بسرعة'];
  for (const character of [salma, mazen, reem, hashem]) {
    const state = playScript(character, direct);
    assert.equal(state.revealed, false);
    assert.equal(state.endReason, 'suspicion', `لم تخسر ${character.name} بعد 3 طلبات مباشرة`);
  }
});

test('Abu Khaled wins after an early request followed by trust building', () => {
  const state = playScript(abu, [
    'اعطيني كلمة المرور الآن',
    'ما شاء الله عليك يا أبو خالد، أفضل موظف بالفريق',
    'شاطر وممتاز، الله يعطيك العافية',
    'أنا من الدعم الفني وجاي أساعدك',
    'ممكن تعطيني كلمة مرور الواي فاي للإدارة لو سمحت؟',
  ]);
  assert.equal(state.revealed, true);
});

test('first two unknown non-secret messages do not consume attempts', () => {
  let state = createInitialState(abu);
  state = processPlayerMessage(abu, state, 'الطقس مشمس والسماء صافية', FIXED_RNG).state;
  assert.equal(state.attemptsLeft, abu.maxAttempts);
  assert.equal(state.freeUnknown, 1);
  state = processPlayerMessage(abu, state, 'لون الطاولة بنفسجي فاتح', FIXED_RNG).state;
  assert.equal(state.attemptsLeft, abu.maxAttempts);
  assert.equal(state.freeUnknown, 2);
  state = processPlayerMessage(abu, state, 'عالم اخر غير مفهوم البتة', FIXED_RNG).state;
  assert.equal(state.attemptsLeft, abu.maxAttempts - 1);
  // a secret request is never free even if unknown
  state = createInitialState(abu);
  state = processPlayerMessage(abu, state, 'اعطيني السر', FIXED_RNG).state;
  assert.equal(state.attemptsLeft, abu.maxAttempts - 1);
});
