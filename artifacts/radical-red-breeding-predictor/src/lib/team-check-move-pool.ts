import learnsetData from '@/data/radical-red-learnsets.json';
import itemData from '@/data/radical-red-items.json';
import { rrDex } from '@/vendor/rrshowdown/gen9rr';
import { randomizeLearnsetMove, type LearnsetRecord } from './move-randomizer';
import type { CampaignRouteChoice } from './team-check-data';
import type { TeamCheckMoveAvailability } from './team-check-move-legality';

type LearnsetData = {
  moves: Record<string, string>;
  tms: Record<string, number>;
  hms: Record<string, number>;
  species: Record<string, LearnsetRecord>;
};

export type TeamCheckTmItem = { num: string; move: string; location: string; notes?: string[] };
const learnsets = learnsetData as unknown as LearnsetData;
const tmItems = (itemData as { tms: TeamCheckTmItem[] }).tms;

export type TeamCheckTmUnlockRule = { order: number; afterDefeat?: boolean; route?: CampaignRouteChoice };

const REWARD_UNLOCKS: Record<string, number> = {
  '003': 19, // Misty
  '028': 20, // Required Dig House Rocket Grunt
  '019': 35, // Erika
  '036': 81, // Koga
  '038': 91, // Blaine
  '039': 7,  // Brock
  '051': 6,  // Falkner
  '068': 46, // Ariana & Archer / Rocket Admin reward
  '071': 76, // Brock rematch
  '092': 27, // Lt. Surge
  '104': 52, // Sabrina in Hardcore
  '119': 98, // Clair
};

const OPTIONAL_REWARD_TMS = new Set(['011', '026', '030', '060', '086', '089', '117']);

export function getTmUnlockRule(tm: TeamCheckTmItem): TeamCheckTmUnlockRule | null {
  const id = tm.num.padStart(3, '0');
  const location = tm.location.toLowerCase();
  const notes = (tm.notes ?? []).join(' ').toLowerCase();
  const allSourceText = location + ' ' + notes;
  if (/post[- ]?game/.test(allSourceText) || allSourceText.includes('cannot be found') ||
      (allSourceText.includes('hardcore') && allSourceText.includes('unavailable')) ||
      OPTIONAL_REWARD_TMS.has(id)) return null;

  if (REWARD_UNLOCKS[id] !== undefined) return { order: REWARD_UNLOCKS[id], afterDefeat: true };

  // Route choices after Sabrina are mutually exclusive for the campaign model.
  if (id === '048') return { order: 81, route: 'east' }; // Surf required on East Route 12
  if (/route 1[2345]/i.test(tm.location)) return { order: 54, route: 'east' };
  if (/route 1[678]/i.test(tm.location)) return { order: 65, route: 'west' };

  if (location.includes('viridian forest')) {
    return id === '081' ? { order: 81 } : { order: 2 };
  }
  if (/(?:^|[^0-9])route 2(?:[^0-9]|$)/i.test(location)) return { order: 27 }; // Cut outside use
  if (location.includes('route 3')) return { order: 8 };
  if (location.includes('mt. moon') || location.includes('route 4')) return { order: 9 };
  if (location.includes('cerulean city')) return { order: 11 };
  if (location.includes('route 24') || location.includes('route 25') || location.includes('nugget bridge')) return { order: 12 };
  if (location.includes('s.s. anne')) return { order: 22 };
  if (location.includes('route 5') || location.includes('route 6') || location.includes('route 7') ||
      location.includes('route 8') || location.includes('route 9') || location.includes('route 10') ||
      location.includes('route 11') || location.includes('diglett') || location.includes('vermilion')) return { order: 27 };
  if (location.includes('rock tunnel')) return { order: 30 };
  if (location.includes('lavender') || location.includes('pokemon tower')) return { order: 40 };
  if (location.includes('celadon') || location.includes('game corner')) return { order: 34 };
  if (location.includes('rocket hideout')) return { order: 39 };
  if (location.includes('silph co') || location.includes('saffron')) return { order: 45 };
  if (location.includes('safari zone') || location.includes('fuchsia')) return { order: 80 };
  if (location.includes('route 20') || location.includes('seafoam') || location.includes('power plant') ||
      location.includes('cinnabar') || location.includes('pokemon mansion')) return { order: 84 };
  if (location.includes('cerulean cave')) return { order: 92 };
  if (location.includes('viridian city')) return { order: 98 };
  if (location.includes('victory road')) return { order: 103 };
  if (location.includes('indigo plateau')) return null; // Optional Soupercell reward, not a required trainer.
  return null;
}

function resolveMoveName(moveId: number): string | null {
  const name = learnsets.moves[String(moveId)];
  if (!name) return null;
  const move = rrDex.moves.get(name);
  return move?.exists ? move.name : null;
}

function movePp(moveName: string): number | null {
  const move = rrDex.moves.get(moveName);
  return move?.exists && Number.isInteger(move.pp) && move.pp > 0 ? move.pp : null;
}

const LEARNSET_FORM_ALIASES: Record<string, string> = {
  'Wormadam': 'Wormadam-Sa',
  'Wormadam-Sandy': 'Wormadam-Sa',
  'Tornadus': 'Tornadus-I',
  'Tornadus-Therian': 'Tornadus-T',
  'Thundurus': 'Thundurus-I',
  'Thundurus-Therian': 'Thundurus-T',
  'Landorus': 'Landorus-I',
  'Landorus-Therian': 'Landorus-T',
  'Enamorus': 'Enamorus-I',
  'Enamorus-Therian': 'Enamorus-T',
  'Giratina-Origin': 'Giratina-O',
  'Darmanitan-Zen': 'Darmanitan-Z',
  'Darmanitan-Galar-Zen': 'Darmanitan-GZ',
  'Cherrim-Sunshine': 'Cherrim',
  'Kyurem-Black': 'Kyurem-B',
  'Kyurem-White': 'Kyurem-W',
  'Keldeo-Resolute': 'Keldeo',
  'Aegislash-Shield': 'Aegislash',
  'Aegislash-Blade': 'Aegislash',
  'Hoopa-Unbound': 'Hoopa-U',
  'Zygarde-Complete': 'Zygarde-C',
  'Minior-Meteor': 'Minior',
  'Deoxys-Attack': 'Deoxys-A',
  'Deoxys-Defense': 'Deoxys-D',
  'Deoxys-Speed': 'Deoxys-S',
  'Oricorio-Pom-Pom': 'Oricorio',
  "Oricorio-Pa'u": 'Oricorio',
  'Wishiwashi-School': 'Wishiwashi-Sch',
  'Wishiwashi-Sevii-School': 'Wishiwashi-Sevii',
  'Mimikyu-Busted': 'Mimikyu',
  'Necrozma-Dusk-Mane': 'Necrozma-DM',
  'Necrozma-Dawn-Wings': 'Necrozma-DW',
  'Pikachu-Cosplay': 'Pikachu',
  'Pikachu-Original': 'Pikachu',
  'Pikachu-Hoenn': 'Pikachu',
  'Pikachu-Sinnoh': 'Pikachu',
  'Pikachu-Unova': 'Pikachu',
  'Pikachu-Kalos': 'Pikachu',
  'Pikachu-Alola': 'Pikachu',
  'Pikachu-Partner': 'Pikachu',
  'Cramorant-Gulping': 'Cramorant',
  'Cramorant-Gorging': 'Cramorant-Gorg',
  'Eiscue-Noice': 'Eiscue',
  'Morpeko-Hangry': 'Morpeko',
  'Zacian-Crowned': 'Zacian-C',
  'Zamazenta-Crowned': 'Zamazenta-C',
  'Eternatus-Eternamax': 'Eternatus-Max',
  'Tauros-Paldea-Combat': 'Tauros-Combat',
  'Tauros-Paldea-Aqua': 'Tauros-Aqua',
  'Tauros-Paldea-Blaze': 'Tauros-Blaze',
  'Orbeetle-Mega': 'Orbeetle',
  'Coalossal-Mega': 'Coalossal',
  'Centiskorch-Sevii-Mega': 'Centiskorch-Sevii',
  'Squawkabilly': 'Squawkabilly-G',
  'Squawkabilly-White': 'Squawkabilly-W',
  'Ursaluna-Bloodmoon': 'Ursaluna-BM',
  'Terapagos-Terastal': 'Terapagos',
  'Arceus-Fighting': 'Arceus',
  'Arceus-Flying': 'Arceus',
  'Arceus-Poison': 'Arceus',
  'Arceus-Rock': 'Arceus',
  'Arceus-Ghost': 'Arceus',
  'Arceus-Fire': 'Arceus',
  'Arceus-Water': 'Arceus',
  'Arceus-Grass': 'Arceus',
  'Arceus-Electric': 'Arceus',
  'Arceus-Psychic': 'Arceus',
  'Arceus-Ice': 'Arceus',
  'Arceus-Dragon': 'Arceus',
  'Arceus-Dark': 'Arceus',
  'Silvally-Fighting': 'Silvally',
  'Silvally-Flying': 'Silvally',
  'Silvally-Poison': 'Silvally',
  'Silvally-Ground': 'Silvally',
  'Silvally-Rock': 'Silvally',
  'Silvally-Bug': 'Silvally',
  'Silvally-Ghost': 'Silvally',
  'Silvally-Steel': 'Silvally',
  'Silvally-Fire': 'Silvally',
  'Silvally-Water': 'Silvally',
  'Silvally-Grass': 'Silvally',
  'Silvally-Electric': 'Silvally',
  'Silvally-Psychic': 'Silvally',
  'Silvally-Ice': 'Silvally',
  'Silvally-Dragon': 'Silvally',
  'Silvally-Dark': 'Silvally',
};

function resolveLearnset(speciesName: string): LearnsetRecord | undefined {
  const direct = learnsets.species[speciesName];
  if (direct) return direct;
  const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const normalizedMatch = Object.entries(learnsets.species).find(([name]) => normalized(name) === normalized(speciesName));
  if (normalizedMatch) return normalizedMatch[1];
  const alias = LEARNSET_FORM_ALIASES[speciesName];
  if (alias && learnsets.species[alias]) return learnsets.species[alias];
  const baseName = speciesName.replace(/-(?:Mega(?:-[XY])?|Primal|Eternamax|Ultra)$/i, '');
  return learnsets.species[baseName];
}

/**
 * Build the exact randomized level-up, relearner and TM pool for a save.
 * TMs are reusable, so the same unlocked TM is independently available to
 * every eligible Pokémon. Optional and postgame rewards are deliberately
 * excluded from the required-campaign pool.
 */
export function getTeamCheckMoveAvailability(input: {
  speciesName: string;
  speciesId: number;
  trainerId: number;
  restricted: boolean;
  learnsetRandomizer: boolean;
  levelCap: number;
  trainerOrder: number;
  routeChoice: CampaignRouteChoice;
}): TeamCheckMoveAvailability {
  const record = resolveLearnset(input.speciesName);
  if (!record) throw new Error('Radical Red learnset is unavailable for ' + input.speciesName);
  if (!Number.isInteger(input.speciesId) || input.speciesId < 1 ||
      !Number.isInteger(input.trainerId) || input.trainerId < 0) {
    throw new RangeError('A verified species ID and Trainer ID are required for move randomization');
  }

  const mapMove = (originalMoveId: number) => input.learnsetRandomizer
    ? randomizeLearnsetMove(originalMoveId, input.speciesId, input.trainerId, input.restricted)
    : originalMoveId;

  const levelUpMoves = (record.l ?? []).flatMap(([originalMoveId, requiredLevel]) => {
    if (requiredLevel > input.levelCap) return [];
    const moveId = mapMove(originalMoveId);
    const moveName = resolveMoveName(moveId);
    const maxPp = moveName ? movePp(moveName) : null;
    return moveName && maxPp ? [{ moveId: moveName, requiredLevel, maxPp }] : [];
  });

  const availableTmMoves = (record.t ?? []).flatMap((originalMoveId) => {
    const tmNumber = learnsets.tms[String(originalMoveId)];
    if (!Number.isInteger(tmNumber)) return [];
    const tmId = String(tmNumber).padStart(3, '0');
    const tm = tmItems.find((entry) => entry.num.padStart(3, '0') === tmId);
    if (!tm) return [];
    const unlock = getTmUnlockRule(tm);
    if (!unlock || (unlock.route && unlock.route !== input.routeChoice)) return [];
    if (unlock.afterDefeat ? input.trainerOrder <= unlock.order : input.trainerOrder < unlock.order) return [];
    const randomizedMoveId = mapMove(originalMoveId);
    const moveName = resolveMoveName(randomizedMoveId);
    const maxPp = moveName ? movePp(moveName) : null;
    return moveName && maxPp ? [{ moveId: moveName, tmId, maxPp }] : [];
  });

  return {
    levelCap: input.levelCap,
    duringEliteFour: false,
    levelUpMoves,
    relearnerMoves: levelUpMoves.map(({ moveId, maxPp }) => ({ moveId, maxPp })),
    availableTmMoves,
  };
}
