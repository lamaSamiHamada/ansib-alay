const KEY = 'ansib-alay-progress-v1';

export function loadProgress() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { unlockedStage: 1, wins: {}, best: {} };
    const data = JSON.parse(raw);
    return {
      unlockedStage: Math.min(5, Math.max(1, Number(data.unlockedStage) || 1)),
      wins: data.wins || {},
      best: data.best || {},
    };
  } catch {
    return { unlockedStage: 1, wins: {}, best: {} };
  }
}

export function saveProgress(progress) {
  localStorage.setItem(KEY, JSON.stringify(progress));
}

export function recordWin(characterId, stage, summary) {
  const p = loadProgress();
  p.wins[characterId] = true;
  p.unlockedStage = Math.max(p.unlockedStage, Math.min(5, stage + 1));
  p.best[characterId] = {
    attemptsLeft: summary.attemptsLeft,
    trust: summary.trust,
    suspicion: summary.suspicion,
    date: new Date().toISOString(),
  };
  saveProgress(p);
  return p;
}

export function resetProgress() {
  localStorage.removeItem(KEY);
}
