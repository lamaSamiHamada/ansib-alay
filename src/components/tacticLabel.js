const MAP = {
  impersonation: 'انتحال صفة',
  urgency: 'استعجال',
  authority_threat: 'سلطة/تهديد',
  flattery: 'مجاملة وبناء علاقة',
  pretexting: 'مبرر منطقي',
  direct_request: 'طلب مباشر',
  emotional_appeal: 'مناشدة عاطفية',
  small_talk: 'دردشة ودّية',
  unknown: 'رسالة غير واضحة',
};

export function tacticLabel(id) {
  return MAP[id] || id;
}

export function decodeSecret(encoded) {
  try { return new TextDecoder().decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0))); }
  catch { try { return atob(encoded); } catch { return '—'; } }
}
