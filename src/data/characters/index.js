import abuKhaled from './abu_khaled.json' with { type: 'json' };
import salma from './salma.json' with { type: 'json' };
import mazen from './mazen.json' with { type: 'json' };
import reem from './reem.json' with { type: 'json' };
import hashem from './hashem.json' with { type: 'json' };

export const CHARACTERS = [abuKhaled, salma, mazen, reem, hashem];

export function getCharacterById(id) {
  return CHARACTERS.find((c) => c.id === id);
}

export function getCharacterByStage(stage) {
  return CHARACTERS.find((c) => c.stage === Number(stage));
}
