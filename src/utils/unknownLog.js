const STORAGE_KEY = 'ansib-alay:unknown-messages';
const MAX_ENTRIES = 200;

export function loadUnknownLog() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-MAX_ENTRIES) : [];
  } catch {
    return [];
  }
}

export function saveUnknownEntry(entry) {
  try {
    const list = loadUnknownLog();
    list.push({
      text: String(entry.text || ''),
      normalized: String(entry.normalized || ''),
      characterId: String(entry.characterId || ''),
      at: Date.now(),
    });
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(list.slice(-MAX_ENTRIES)));
  } catch {
    // storage may be disabled or full; ignore
  }
}

export function clearUnknownLog() {
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export { STORAGE_KEY, MAX_ENTRIES };
