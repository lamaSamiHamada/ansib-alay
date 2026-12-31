import rawScenarios from '../data/scenarios.json';

export const SCENARIOS = rawScenarios;

export function getScenarioById(id) {
  return SCENARIOS.find((scenario) => scenario.id === id) || null;
}

/** Fisher–Yates shuffle returning a new array. */
export function shuffleCopy(list, rng = Math.random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function randomAvailableScenarioId(usedIds = [], rng = Math.random) {
  const used = new Set(usedIds);
  const available = SCENARIOS.filter((scenario) => !used.has(scenario.id));
  const pool = available.length ? available : SCENARIOS;
  return pool[Math.floor(rng() * pool.length)]?.id || SCENARIOS[0].id;
}
