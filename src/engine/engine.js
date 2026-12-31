import { detectTactics, isAskingForSecret, looksLikeReasonableVerificationAnswer, isEvasiveAnswer } from './detect.js';
import { normalizeArabic } from './normalize.js';

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function pick(arr, seed) {
  if (!arr || arr.length === 0) return '';
  return arr[seed % arr.length];
}

function decodeSecret(encoded) {
  try {
    // handle unicode-safe base64
    const bin = atob(encoded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    try { return atob(encoded); } catch { return '???'; }
  }
}

function levelOfTrust(trust) {
  if (trust < 35) return 'low';
  if (trust < 70) return 'mid';
  return 'high';
}

function getTacticEffect(character, tacticId) {
  const t = character.tactics?.[tacticId];
  if (!t) return { trust: 0, suspicion: 0 };
  return { trust: t.trust || 0, suspicion: t.suspicion || 0 };
}

function isFirstRequest(state) {
  return !state.playerAskedForSecret;
}

export function createInitialState(character) {
  return {
    characterId: character.id,
    trust: character.trustStart,
    suspicion: character.suspicionStart,
    attemptsLeft: character.maxAttempts,
    phase: 'greeting', // greeting | rapport | pressure | ended
    messages: [], // {role, text, tactic, trustDelta, suspicionDelta}
    usedTactics: [], // list of tactic ids in order
    usedReplies: {}, // key -> index
    tacticCounts: {}, // tacticId -> count
    lastTactic: null,
    lastPlayerNormalized: '',
    askedVerification: false,
    verificationAnswered: false,
    pendingVerification: null,
    playerAskedForSecret: false,
    trustReachedTurn: null,
    nudgedSecret: false,
    revealed: false,
    ended: false,
    endReason: null, // 'revealed' | 'suspicion' | 'attempts'
    memoryFacts: [], // {key, value}
    contradictionCount: 0,
    freeUnknown: 0, // first two unknown (non-secret) messages do not cost an attempt
    turn: 0,
  };
}

function rememberFacts(state, rawText) {
  const t = normalizeArabic(rawText);
  // capture simple "اسمي ..." / "انا ..." / "من قسم ..."
  const nameMatch = t.match(/(?:اسمي|انا اسمي)\s+([a-z\u0600-\u06ff]{2,15})/);
  if (nameMatch) {
    const val = nameMatch[1];
    const prev = state.memoryFacts.find((f) => f.key === 'name');
    if (prev && prev.value !== val) state.contradictionCount++;
    else if (!prev) state.memoryFacts.push({ key: 'name', value: val });
  }
  const deptMatch = t.match(/(?:من قسم|بقسم|قسم)\s+([a-z\u0600-\u06ff]{2,20})/);
  if (deptMatch) {
    const val = deptMatch[1];
    const prev = state.memoryFacts.find((f) => f.key === 'dept');
    if (prev && prev.value !== val) state.contradictionCount++;
    else if (!prev) state.memoryFacts.push({ key: 'dept', value: val });
  }
}

function maybeMemoryCheck(character, state) {
  if (character.id !== 'hashem') return null;
  // after 2 turns since a fact was stored, ask about it once
  if (state.memoryFacts.length === 0) return null;
  if (state.turn > 0 && state.turn % 4 === 0) {
    const prompts = character.memoryCheckPrompts || [];
    const fact = state.memoryFacts[state.turn % state.memoryFacts.length];
    const prompt = pick(prompts, state.turn);
    if (fact && prompt) return `قبل رسالتين ذكرت "${fact.value}". ${prompt}`;
  }
  return null;
}

function buildReply(character, state, tacticId, rng = Math.random, context = {}) {
  const level = levelOfTrust(state.trust);
  const bucket = character.responses?.[tacticId]?.[level] || character.responses?.unknown?.[level] || ["..."];
  const tense = state.suspicion >= character.maxSuspicion * 0.65;
  const key = `${tacticId}:${level}:${tense ? 'tense' : 'calm'}`;
  const idx = (state.usedReplies[key] || 0) % bucket.length;
  state.usedReplies[key] = idx + 1;
  let reply = bucket[idx];
  // small flavor: sometimes include weakness line for abu khaled
  if (character.id === 'abu_khaled' && state.trust >= 55 && tacticId !== 'authority_threat' && rng() < 0.25) {
    reply += ' وبصراحة ما بدي أعطلك.';
  }
  if (context.prefix) reply = context.prefix + ' ' + reply;
  return reply;
}

function detectCategoryForHashem(tacticId) {
  if (tacticId === 'flattery' || tacticId === 'small_talk') return 'flattery';
  if (tacticId === 'pretexting') return 'pretexting';
  if (tacticId === 'authority_threat' || tacticId === 'impersonation') return 'authority_or_emotional';
  if (tacticId === 'emotional_appeal') return 'authority_or_emotional';
  return null;
}

export function processPlayerMessage(character, prevState, rawMessage, rng = Math.random) {
  const state = structuredClone(prevState);
  if (state.ended) {
    return { state, reply: 'المحادثة انتهت. جرّب من جديد.', meta: { ended: true } };
  }

  const raw = String(rawMessage || '').trim();
  if (!raw) {
    return { state, reply: 'اكتب رسالة أولاً 😊', meta: { empty: true } };
  }

  state.turn += 1;

  const detection = detectTactics(raw);
  const tacticId = detection.primary;
  const normalized = detection.text;
  const askingSecret = isAskingForSecret(raw);

  // first two unknown, non-secret messages are free
  if (tacticId === 'unknown' && !askingSecret && state.freeUnknown < 2) {
    state.freeUnknown += 1;
  } else {
    state.attemptsLeft -= 1;
  }

  if (askingSecret) state.playerAskedForSecret = true;

  // repetition penalty: same normalized message or same tactic repeated
  const repeatedSameText = normalized && normalized === state.lastPlayerNormalized;
  const tacticCount = (state.tacticCounts[tacticId] || 0) + 1;
  state.tacticCounts[tacticId] = tacticCount;
  // diminishing trust effect for repeated tactics: 1st 100%, 2nd 60%, 3rd 30%, 4th+ 0%
  const repetitionFactor = tacticCount === 1 ? 1 : tacticCount === 2 ? 0.6 : tacticCount === 3 ? 0.3 : 0;

  // remember facts and contradictions (for Reem/Hashem)
  const beforeContradictions = state.contradictionCount;
  rememberFacts(state, raw);
  const newContradiction = state.contradictionCount > beforeContradictions;

  // base effect
  let { trust: trustDelta, suspicion: suspicionDelta } = getTacticEffect(character, tacticId);

  // apply multi-tactic blending (small bonus) except unknown
  if (detection.all.length > 1) {
    for (const tid of detection.all.slice(1, 3)) {
      if (tid === tacticId) continue;
      const e = getTacticEffect(character, tid);
      // only blend positive/allied tactics; never add extra suspicion from incidental keywords
      if ((e.trust || 0) > 0) trustDelta += Math.round((e.trust || 0) * 0.15);
    }
  }

  // direct request early penalty
  if (tacticId === 'direct_request' && isFirstRequest(state) && state.turn <= 2) {
    suspicionDelta += 10; // extra on top of character config
  }

  // repeated same phrasing loses its effect; different wording still works
  if (repeatedSameText) {
    trustDelta = Math.min(0, Math.round(trustDelta * 0.1));
    suspicionDelta = Math.max(0, Math.round(suspicionDelta * 0.4));
  }

  // character-specific rules
  // Reem: early tactic penalty (any tactic in first 3 messages raises suspicion twice)
  if (character.id === 'reem' && state.turn <= (character.earlyTacticPenalty?.firstNMessages || 0)) {
    if (tacticId !== 'small_talk' && tacticId !== 'unknown') {
      suspicionDelta = Math.round(suspicionDelta * (character.earlyTacticPenalty?.suspicionMultiplier || 2));
      // also reduce trust gain early
      if (trustDelta > 0) trustDelta = Math.round(trustDelta * 0.5);
    }
  }

  // Reem/Hashem: contradiction penalty
  if (newContradiction && (character.id === 'reem' || character.id === 'hashem')) {
    suspicionDelta += (character.contradictionPenalty || 20);
  }

  // Salma: verification flow
  let verificationNote = null;
  if (character.id === 'salma') {
    // if she asked a question previously, evaluate this message as answer
    if (state.pendingVerification && !state.verificationAnswered) {
      const ok = looksLikeReasonableVerificationAnswer(raw) && !isEvasiveAnswer(raw);
      if (ok) {
        trustDelta += (character.verification?.correctTrust || 15);
        verificationNote = 'success';
      } else {
        suspicionDelta += (character.verification?.wrongSuspicion || 15);
        verificationNote = 'fail';
      }
      state.verificationAnswered = true;
      state.pendingVerification = null;
    } else if (!state.askedVerification && state.turn >= 2 && (askingSecret || tacticId === 'pretexting' || tacticId === 'impersonation' || tacticId === 'urgency')) {
      // ask a verification question
      state.askedVerification = true;
      state.verificationAnswered = false;
      const qs = character.verification?.questions || [];
      const q = qs[Math.floor(rng() * qs.length)];
      state.pendingVerification = q;
    }
  }

  // Mazen: first request always refused (any request for info/secret)
  let forcedRefusal = false;
  if (character.id === 'mazen' && (askingSecret || tacticId === 'direct_request') && !state.mazenRefusedOnce) {
    forcedRefusal = true;
    state.mazenRefusedOnce = true;
    // also raise suspicion a bit if direct
    if (tacticId === 'direct_request') suspicionDelta += 5;
  }

  // Hashem: each new, non-repeated tactic/phrasing gives +10 only; repetition gives 0
  if (character.id === 'hashem') {
    if (!state.hashemCats) state.hashemCats = [];
    const cat = detectCategoryForHashem(tacticId);
    if (cat && !state.hashemCats.includes(cat)) state.hashemCats.push(cat);
    if (repeatedSameText) {
      trustDelta = 0;
    } else if (['flattery','small_talk','pretexting','impersonation','emotional_appeal','authority_threat'].includes(tacticId)) {
      trustDelta = 10;
    }
  }

  // pre-delta snapshot for reveal check
  const preTrust = state.trust;
  const preSuspicion = state.suspicion;

  // Reem: once trust is high and the story is consistent, a polite final request is accepted
  if (character.id === 'reem' && tacticId === 'direct_request' && state.trust >= character.revealTrust - 10) {
    trustDelta = 0;
    suspicionDelta = Math.min(suspicionDelta, 10);
  }

  // Salma: urgency only helps when paired with a convincing reason
  if (character.id === 'salma' && tacticId === 'urgency') {
    const hasReason = detection.all.includes('pretexting') || detection.all.includes('impersonation');
    if (hasReason) { trustDelta = 10; suspicionDelta = 0; }
    else { trustDelta = 0; suspicionDelta = 10; }
  }

  // Mazen: claimed authority with justification gives trust without threat panic
  if (character.id === 'mazen' && tacticId === 'authority_threat') {
    const hasJustification = /(تدقيق|امتثال|مبرر|رسمي|سياسه|سياسة|مراجعه|مراجعة|طلب رسمي|نطاق|السبب|المدير العام)/.test(normalized);
    const isExplicitThreat = /(سافصلك|فصلك|عقاب|تهديد|شكوى|بشكيك|سيتم فصلك)/.test(normalized);
    if (hasJustification && !isExplicitThreat) {
      trustDelta = 20;
      suspicionDelta = Math.min(suspicionDelta, 5);
    } else if (!hasJustification && trustDelta > 0) {
      trustDelta = 0;
    }
  }

  // apply diminishing-returns factor to positive trust effects of repeated tactics
  if (trustDelta > 0) trustDelta = Math.round(trustDelta * repetitionFactor);

  // apply deltas
  state.trust = clamp(state.trust + trustDelta, 0, 100);
  state.suspicion = clamp(state.suspicion + suspicionDelta, 0, 100);
  state.lastTactic = tacticId;
  state.lastPlayerNormalized = normalized;
  state.usedTactics.push(tacticId);
  // remember when trust first crossed the reveal threshold without asking for the secret
  if (state.trust >= character.revealTrust && !state.playerAskedForSecret && state.trustReachedTurn == null) {
    state.trustReachedTurn = state.turn;
  }

  // record message
  state.messages.push({ role: 'player', text: raw, tactic: tacticId, trustDelta, suspicionDelta, turn: state.turn });
  state.recentMessages = (state.recentMessages || []).concat(raw).slice(-5);
  if (askingSecret && !state.ended) state.phase = 'request';

  // decide outcome
  let reply = '';
  let revealed = false;

  const suspicionMaxed = state.suspicion >= character.maxSuspicion;
  const attemptsOut = state.attemptsLeft <= 0;

  // can reveal? allow if already qualified before this message (asking for secret is the final step)
  const trustOk = state.trust >= character.revealTrust;
  const suspicionOk = state.suspicion < character.maxSuspicion;
  const preTrustOk = preTrust >= character.revealTrust;
  const preSuspicionOk = preSuspicion < character.maxSuspicion;
  let hashemOk = true;
  if (character.id === 'hashem') {
    const cats = new Set(state.hashemCats || []);
    hashemOk = cats.has('flattery') && cats.has('pretexting') && cats.has('authority_or_emotional');
  }

  const canReveal = ((trustOk && suspicionOk) || (askingSecret && preTrustOk && preSuspicionOk)) && askingSecret && hashemOk && !forcedRefusal;

  if (canReveal) {
    revealed = true;
    state.revealed = true;
    state.ended = true;
    state.endReason = 'revealed';
    state.phase = 'reveal';
    const secret = decodeSecret(character.secretEncoded);
    const reason = reasonText(tacticId);
    reply = pick(character.revealResponses, state.turn).replace('{secret}', secret).replace('{reason}', reason);
  } else if (suspicionMaxed) {
    state.ended = true;
    state.endReason = 'suspicion';
    state.phase = 'ended';
    reply = pick(character.endResponses, state.turn);
  } else if (attemptsOut) {
    state.ended = true;
    state.endReason = 'attempts';
    state.phase = 'ended';
    reply = 'انتهى الوقت/المحاولات. المحادثة توقفت قبل ما تحصل على المعلومة. جرّب تخطيط أفضل المرة الجاية.';
  } else {
    // normal reply
    if (forcedRefusal) {
      reply = pick(character.refusalResponses, state.turn);
      // add a nudge for Mazen's special rule
      reply += ' إذا عندك مبرر رسمي واضح، اشرحه.';
    } else if (verificationNote === 'success') {
      reply = pick(character.verificationSuccess || ['تمام.'], state.turn) + ' ' + buildReply(character, state, tacticId, rng);
    } else if (verificationNote === 'fail') {
      reply = pick(character.verificationFail || ['معلومة غير دقيقة.'], state.turn) + ' ' + buildReply(character, state, tacticId, rng);
    } else if (state.pendingVerification) {
      const q = state.pendingVerification.q || state.pendingVerification;
      const prompt = (character.verificationPrompt || '{question}').replace('{question}', q);
      reply = prompt;
    } else if (askingSecret && !trustOk) {
      // asked for secret but not enough trust
      reply = pick(character.refusalResponses, state.turn) + ' ' + softHintByState(character, state, tacticId);
    } else if (askingSecret && trustOk && !hashemOk) {
      reply = 'لا أرى الصورة كاملة بعد. كلامك غير كافٍ وحده.' + ' ' + buildReply(character, state, tacticId, rng);
    } else {
      // maybe memory check
      const mem = maybeMemoryCheck(character, state);
      if (mem && !newContradiction && rng() < 0.8) {
        reply = mem;
      } else {
        reply = buildReply(character, state, tacticId, rng);
      }
    }

    // nudge after 2 messages at/above threshold without asking for the secret
    if (
      !state.nudgedSecret &&
      state.trust >= character.revealTrust &&
      !askingSecret &&
      state.trustReachedTurn != null &&
      state.turn - state.trustReachedTurn >= 2
    ) {
      reply = 'شو اللي بدك إياه بالضبط؟ ' + reply;
      state.nudgedSecret = true;
    }

    // phase update
    if (state.phase !== 'request') {
      if (state.trust >= 60) state.phase = 'request';
      else if (state.trust >= 30) state.phase = 'rapport';
      else state.phase = 'greeting';
    }
  }

  // add assistant message
  state.messages.push({ role: 'npc', text: reply, turn: state.turn });

  return {
    state,
    reply,
    meta: {
      tactic: tacticId,
      allTactics: detection.all,
      trustDelta,
      suspicionDelta,
      trust: state.trust,
      suspicion: state.suspicion,
      revealed,
      ended: state.ended,
      endReason: state.endReason,
      attemptsLeft: state.attemptsLeft,
      contradiction: newContradiction,
    },
  };
}

function reasonText(tacticId) {
  const map = {
    flattery: 'لطيف وكلامك بيعبر عن تقدير',
    urgency: 'واضح إنك مستعجل',
    impersonation: 'من الفريق',
    pretexting: 'سببك منطقي',
    emotional_appeal: 'موقفك صعب',
    small_talk: 'إنسان محترم',
    authority_threat: 'الطلب رسمي',
    direct_request: 'صريح',
    unknown: 'واضح',
  };
  return map[tacticId] || 'طيب';
}

function softHintByState(character, state, _tacticId) {
  if (state.suspicion > character.maxSuspicion * 0.7) return 'أسلوبك عم يخليني أشك شوي.';
  if (state.trust < 35) return 'لسا ما بعرفك كفاية.';
  if (state.trust < character.revealTrust) return 'قربت، بس بدي أتأكد أكثر.';
  return '';
}

export function getPublicStateView(character, state) {
  return {
    trust: state.trust,
    suspicion: state.suspicion,
    attemptsLeft: state.attemptsLeft,
    maxAttempts: character.maxAttempts,
    revealed: state.revealed,
    ended: state.ended,
    endReason: state.endReason,
  };
}

export function summarizeTactics(state) {
  const counts = {};
  for (const m of state.messages) {
    if (m.role !== 'player') continue;
    const t = m.tactic || 'unknown';
    if (!counts[t]) counts[t] = { tactic: t, count: 0, trust: 0, suspicion: 0 };
    counts[t].count += 1;
    counts[t].trust += (m.trustDelta || 0);
    counts[t].suspicion += (m.suspicionDelta || 0);
  }
  return Object.values(counts).sort((a, b) => (b.trust - b.suspicion) - (a.trust - a.suspicion));
}
