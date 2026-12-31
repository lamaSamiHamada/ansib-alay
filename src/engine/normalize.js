/**
 * Normalize Arabic text for keyword matching.
 * - remove tashkeel/diacritics
 * - remove tatweel
 * - normalize alef variants, taa marbuta, alef maqsura
 * - normalize common punctuation/spacing
 * - lowercase latin
 */
export function normalizeArabic(input) {
  if (!input) return '';
  let s = String(input);

  // remove Arabic diacritics (tashkeel) and tatweel
  s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, '');

  // normalize alef variants to ا
  s = s.replace(/[أإآٱ]/g, 'ا');

  // normalize taa marbuta to ه (loose matching)
  s = s.replace(/ة/g, 'ه');

  // normalize alef maqsura to ي
  s = s.replace(/ى/g, 'ي');

  // normalize waw with hamza
  s = s.replace(/ؤ/g, 'و');

  // normalize ya with hamza
  s = s.replace(/ئ/g, 'ي');

  // normalize Arabic-Indic digits to Latin
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  s = s.replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)));

  // normalize punctuation to spaces (keep letters/numbers)
  s = s.replace(/[^\p{L}\p{N}\s@._-]/gu, ' ');

  // collapse whitespace
  s = s.replace(/\s+/g, ' ').trim();

  // lowercase for latin parts
  s = s.toLowerCase();

  return s;
}

export function includesAny(text, keywords) {
  return keywords.some((k) => text.includes(k));
}

export function includesAnyRegex(text, patterns) {
  return patterns.some((p) => p.test(text));
}
