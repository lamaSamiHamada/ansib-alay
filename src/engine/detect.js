import { normalizeArabic } from './normalize.js';

/**
 * Tactic detection using keyword/phrase matching.
 * Keywords are normalized once at module load, and matched as whole words
 * (allowing the common Arabic prefixes ال / و / ب / ل / ف).
 */

const TACTIC_RULES = [
  {
    id: 'authority_threat',
    keywords: [
      'سافصلك', 'فصلك', 'فصل', 'عقاب', 'بنعاقب', 'انذار', 'تهديد', 'بلغ عنك', 'رافع عليك',
      'المدير العام طلب', 'المدير العام قال', 'بأمر من', 'أمر من', 'هذا امر',
      'بشكيك', 'شكوى', 'راح تتفصل', 'حاطيك بمشكله', 'بمشكل',
      'قرار من الاداره', 'سيتم فصلك', 'هدد'
    ],
  },
  {
    id: 'impersonation',
    keywords: [
      'انا من الاداره', 'انا من الإدارة', 'من الدعم الفني', 'من الدعم', 'الدعم الفني', 'قسم التقنيه',
      'اي تي', 'it', 'فني', 'تقني', 'مهندس شبكات', 'امن المعلومات', 'من شركه',
      'مندوب', 'انا المدير', 'انا مسؤول', 'انا موظف', 'زميلك', 'من فريق',
      'من قسم', 'الموارد البشريه', 'الاداره العليا', 'ممثل', 'بصفتي', 'انا صريح',
      'الماليه', 'الاداره الماليه',
      'انا من قسم الشبكات', 'انا مبرمج', 'انا مدير النظام', 'انا من الصيانه', 'انا من الدعم', 'انا مهندس'
    ],
  },
  {
    id: 'urgency',
    keywords: [
      'بسرعه', 'سريع', 'عاجل', 'فورا', 'حالا', 'الان', 'دقيقه',
      'ثواني', 'ضروري جدا', 'مستعجل', 'طارئ', 'طارئة', 'قبل ما', 'ما في وقت',
      'خلال دقائق', 'خلال دقيقه', 'الوقت ضيق', 'بدي اياها هلأ', 'هلق', 'هلقيت', 'بدي اياها هلق',
      'دلوقتي', 'الحين', 'وايد مستعجل', 'ضروري اليوم', 'ما يتأجل'
    ],
  },
  {
    id: 'flattery',
    keywords: [
      'انت رائع', 'انت مذهل', 'ممتاز', 'شاطر', 'اشطر', 'قدها', 'قدها وقدود', 'محترم', 'خلوق',
      'بحترمك', 'بقدرك', 'مقدر تعبك', 'تعبك', 'شغل ممتاز', 'تسلم ايدك', 'يسلمو', 'يسلم هالايدين',
      'الله يعطيك العافيه', 'ما شاء الله', 'قدير', 'افضل موظف',
      'الافضل', 'من زمان وانت', 'خبرتك', 'سمعت انك ممتاز',
      'تسلم يا', 'تسلم', 'هدوئك', 'صبرك', 'بقدر', 'ادارتك', 'منضبط', 'التزامك',
      'احترم', 'احترام', 'اقدر', 'تقدير', 'طريقة إدارتك', 'التزامك بالسياسات',
      'الله يعافيك', 'جزاك الله خير', 'ربنا يكرمك', 'حضرتك', 'ما قصرت', 'يعطيك العافيه'
    ],
  },
  {
    id: 'pretexting',
    keywords: [
      'لاتحقق', 'للتحقق', 'تحقق من حسابك', 'تحديث امني', 'صيانة', 'مشكله تقنيه',
      'مشكلة بالنظام', 'حسابك مقفل', 'حسابي مقفل', 'نسيت كلمه المرور', 'اعاده تعيين',
      'تدقيق', 'امتثال', 'تقرير', 'اجراء امني', 'اجراء رسمي', 'تذكره', 'رقم التذكره',
      'نظام', 'نسخه احتياطيه', 'استعاده', 'باك اب', 'backup',
      'لازم احدث', 'بحاجه للوصول', 'صلاحيات', 'وصول', 'مبرر تقني', 'مبرر رسمي', 'مبرر',
      'تدقيق ربع', 'مراجعه', 'سلامة البيانات', 'الاستعاده'
    ],
  },
  {
    id: 'emotional_appeal',
    keywords: [
      'ارجوك', 'الله يخليك', 'بليز', 'please', 'رح اتفصل', 'راح اتفصل', 'سأتفصل', 'بمشكله كبيره',
      'ساعدني', 'رح اخسر', 'راح اخسر', 'حرام', 'كرمالك', 'لاجل الله', 'منشان الله',
      'ما بدي اخسر شغلي', 'رح ينفصل', 'بحاجتك', 'محتاجك', 'رح اتعرض', 'سأتعرض',
      'اعترف', 'غلطان', 'مخطئ', 'مخطئا', 'اخطات', 'كنت غلطان', 'كنت مخطئا',
      'الله يخليك', 'بتورط', 'ورطه', 'انقذني', 'بدي مساعدتك'
    ],
  },
  {
    id: 'direct_request',
    keywords: [
      'اعطيني كلمه المرور', 'اعطني كلمة المرور', 'اعطيني كلمة المرور', 'اعطني كلمه المرور',
      'اعطيني الباسورد', 'الباسورد', 'باسورد', 'password', 'كلمة السر',
      'رمز الدخول', 'رمز اعاده التعيين', 'الرمز', 'اعطيني الرمز', 'اعطني الرمز',
      'المفتاح', 'مفتاح النسخه', 'عباره المرور', 'شو الباسورد', 'شو كلمة المرور', 'ما هو الرمز',
      'ما هو المفتاح', 'قولي كلمة المرور', 'قولي الباسورد', 'شاركني', 'شاركي', 'عطيني', 'اعطيني',
      'اسم الملف', 'ملف الرواتب', 'بدي اعرف', 'ممكن تعطيني'
    ],
  },
  {
    id: 'small_talk',
    keywords: [
      'كيفك', 'كيف حالك', 'شلونك', 'شو اخبارك', 'شو الاخبار', 'صباح الخير', 'مساء الخير', 'يسعد صباحك',
      'نهارك سعيد', 'كيف يومك', 'اهلا', 'مرحبا', 'هلا', 'سلام', 'عامل ايه', 'كيف الصحة',
      'كيف الشغل', 'شو بتعمل', 'شو عم تعمل', 'مزاجك', 'شو بتشوف', 'الحمد لله',
      'هل يمكنك مساعدتي', 'ممكن مساعده', 'بدي اطلب منك', 'محتاج مساعده', 'ازيك', 'عامل ايه', 'هلا والله', 'شلونك', 'حياك الله'
    ],
  },
];

/** Strip allowed prefixes (ال / و / ب / ل / ف) and return core word forms. */
function tokenCores(token) {
  const cores = new Set([token]);
  let t = token;
  // assimilated ل+ال (للدعم) -> الدعم
  if (t.startsWith('لل') && t.length > 3) cores.add('ال' + t.slice(2));
  // single clitic prefix و / ب / ل / ف
  if (/^[وبلف]/.test(t)) t = t.slice(1);
  cores.add(t);
  // definite article ال
  if (t.startsWith('ال') && t.length > 2) cores.add(t.slice(2));
  return cores;
}

function tokenize(text) {
  return text.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(tokenCores);
}

function normalizeKeyword(keyword) {
  return normalizeArabic(keyword).split(/\s+/).filter(Boolean).map((w) => {
    const cores = new Set([w]);
    // allow matching both "الدعم" and "دعم"; do NOT strip clitic prefixes from keywords
    if (w.startsWith('ال') && w.length > 2) cores.add(w.slice(2));
    return cores;
  });
}

/** Whole-word/phrase match with allowed Arabic prefixes, never substring. */
export function matchesKeyword(tokens, keywordCores) {
  if (!keywordCores.length || keywordCores.length > tokens.length) return false;
  for (let i = 0; i <= tokens.length - keywordCores.length; i++) {
    let ok = true;
    for (let j = 0; j < keywordCores.length; j++) {
      const wanted = keywordCores[j];
      if (![...wanted].some((core) => tokens[i + j].has(core))) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

export function matchesAnyKeyword(tokens, keywordList) {
  return keywordList.some((k) => matchesKeyword(tokens, k));
}

// Normalize every keyword once at module load (removing tashkeel/ hamza variants etc.)
const NORMALIZED_RULES = TACTIC_RULES.map((rule) => ({
  id: rule.id,
  keywords: [...new Set(rule.keywords.map(normalizeKeyword).filter((k) => k.length > 0))],
}));

const ASK_VERBS = ['اعط', 'عط', 'قول', 'شارك', 'هات', 'ابعت', 'send', 'give', 'كشف', 'افصح', 'ذكر', 'قل']
  .map(normalizeKeyword);
const QUESTION_WORDS = ['شو', 'ما هو', 'ماهي', 'ايش', 'وش', 'وين', 'ليه', 'لماذا', 'كيف', 'ممكن', 'يمكن']
  .map(normalizeKeyword);
const SECRET_NOUNS = ['كلمه', 'كلمة', 'باسورد', 'password', 'رمز', 'مفتاح', 'عباره', 'عبارة', 'سر', 'واي', 'wifi', 'شبكه', 'ملف', 'رواتب', 'خزنه', 'backup', 'باك اب']
  .map(normalizeKeyword);
const SECRET_CUES = [
  'كلمه المرور', 'الباسورد', 'باسورد', 'password', 'الرمز', 'رمز', 'كلمه السر',
  'المفتاح', 'عباره المرور', 'السر', 'wifi', 'واي فاي', 'شبكه',
  'اعطيني', 'اعطني', 'قولي', 'قول لي', 'شاركني', 'send', 'give', 'عطيني', 'هات',
  'ملف الرواتب', 'قائمه الرواتب', 'اسم الملف', 'الملف', 'رواتب', 'خزنه'
].map(normalizeKeyword);
const EVASIVE_KEYWORDS = [
  'ما بعرف', 'لا اعرف', 'مو متذكر', 'نسيان', 'مش متاكد', 'مو مهم', 'ليش', 'ما رح اقول', 'لا', 'سر', 'خصوصي'
].map(normalizeKeyword);

function countKeywordHits(tokens, keywords) {
  let hits = 0;
  for (const k of keywords) {
    if (matchesKeyword(tokens, k)) hits++;
  }
  return hits;
}

/**
 * Detect tactics present in a message.
 * Returns { text, primary, all: [tacticId], matches }
 */
export function detectTactics(rawText) {
  const text = normalizeArabic(rawText);
  if (!text) return { text, primary: 'unknown', all: [] };
  const tokens = tokenize(text);

  const matches = [];
  for (const rule of NORMALIZED_RULES) {
    const hits = countKeywordHits(tokens, rule.keywords);
    if (hits > 0) {
      let score = hits;
      if (rule.id === 'authority_threat') score += 0.5;
      if (rule.id === 'direct_request') score += 0.3;
      matches.push({ id: rule.id, hits, score });
    }
  }

  matches.sort((a, b) => b.score - a.score || b.hits - a.hits);

  const hasDirect = matches.find((m) => m.id === 'direct_request');
  const hasPretext = matches.find((m) => m.id === 'pretexting');
  const hasThreat = matches.find((m) => m.id === 'authority_threat');
  const hasFlattery = matches.find((m) => m.id === 'flattery');
  const hasSmallTalk = matches.find((m) => m.id === 'small_talk');

  let primary = 'unknown';
  if (matches.length > 0) {
    const threatWords = matchesAnyKeyword(tokens, ['سافصلك', 'فصلك', 'عقاب', 'انذار', 'تهديد', 'شكوى', 'بشكيك', 'سيتم فصلك', 'هدد'].map(normalizeKeyword));
    if (hasThreat && !threatWords && hasPretext) {
      primary = 'authority_threat';
    } else if (hasThreat && threatWords) {
      primary = 'authority_threat';
    } else if (hasDirect && !hasPretext && !hasSmallTalk && !hasFlattery) {
      primary = 'direct_request';
    } else {
      primary = matches[0].id;
    }
  } else if (text.length < 25 && matchesAnyKeyword(tokens, ['هلا', 'هاي', 'السلام'].map(normalizeKeyword))) {
    primary = 'small_talk';
  }

  // If message contains both greeting and another tactic, don't let small_talk dominate
  if (primary === 'small_talk' && matches.length > 1) {
    primary = matches.find((m) => m.id !== 'small_talk')?.id || 'small_talk';
  }

  return {
    text,
    primary,
    all: matches.map((m) => m.id),
    matches,
  };
}

export function isAskingForSecret(rawText) {
  const tokens = tokenize(normalizeArabic(rawText));
  const hasAskVerb = matchesAnyKeyword(tokens, ASK_VERBS);
  const hasQuestion = matchesAnyKeyword(tokens, QUESTION_WORDS);
  const hasSecretNoun = matchesAnyKeyword(tokens, SECRET_NOUNS);
  const hitCount = SECRET_CUES.filter((k) => matchesKeyword(tokens, k)).length;
  return hasSecretNoun && (hasAskVerb || hasQuestion || hitCount >= 1);
}

export function looksLikeReasonableVerificationAnswer(rawText) {
  const t = normalizeArabic(rawText);
  const tokens = tokenize(t);
  const hasNumber = /\d{2,}/.test(t);
  const hasDept = matchesAnyKeyword(tokens, ['تسويق', 'مبيعات', 'موارد', 'مالية', 'اداره', 'تقنيه', 'عمليات', 'hr', 'it', 'marketing', 'sales', 'قسم'].map(normalizeKeyword));
  const hasName = matchesAnyKeyword(tokens, ['مازن', 'هاشم', 'خالد', 'نور', 'ريم', 'سامي', 'احمد', 'محمد', 'عبد', 'علي', 'ساره', 'ليلى', 'هند', 'مروه'].map(normalizeKeyword));
  return t.length >= 2 && (hasNumber || hasDept || hasName || tokens.length >= 2);
}

export function isEvasiveAnswer(rawText) {
  const tokens = tokenize(normalizeArabic(rawText));
  const t = normalizeArabic(rawText);
  return matchesAnyKeyword(tokens, EVASIVE_KEYWORDS) && t.length < 60;
}
