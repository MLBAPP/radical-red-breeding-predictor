import learnsetData from '@/data/radical-red-learnsets.json';
import type { SpeciesRecord } from '@/lib/breeding-engine';
import type { LoadedSave } from '@/contexts/save-context';
import { getMappedLearnset, type LearnsetRecord } from '@/lib/move-randomizer';
import { filterHardcoreLearnset } from '@/lib/hardcore-rules';
import { getAbilityPrediction } from '@/lib/ability-randomizer';
import { getRadicalRedMoveData } from '@/lib/radical-red-damage';

type RadicalRedLearnsetData = {
  moves: Record<string, string>;
  species: Record<string, LearnsetRecord>;
};
const learnsets = learnsetData as unknown as RadicalRedLearnsetData;

/** Returns the randomized level-up attacks available by the requested level. */
export function getRandomizedLevelUpAttacks(
  pokemon: SpeciesRecord,
  level: number,
  save: LoadedSave,
): string[] {
  const original = learnsets.species[pokemon.name];
  if (!original) return [];

  const mapped = getMappedLearnset(
    original,
    pokemon.id,
    save.analysis.trainerId,
    save.analysis.flags.learnsetRandomizer,
    save.analysis.flags.restricted,
  );
  const legal = filterHardcoreLearnset(
    mapped,
    learnsets.moves,
    save.analysis.flags.hardcore,
  );
  const moveIds = (legal?.l ?? [])
    .filter(([, learnedAt]) => learnedAt <= level)
    .map(([moveId]) => moveId);

  return [...new Set(moveIds)]
    .map((moveId) => learnsets.moves[String(moveId)])
    .filter((name): name is string => Boolean(name))
    .filter((name) => {
      const move = getRadicalRedMoveData(name);
      return Boolean(move && move.power > 0 && move.category !== 'Status');
    });
}

/** All possible save-mapped abilities for this species; unknown mappings stay unknown. */
export function getPotentialRandomizedAbilities(
  pokemon: SpeciesRecord,
  save: LoadedSave,
): string[] {
  const prediction = getAbilityPrediction(pokemon, save);
  if (prediction.randomizationEnabled && !prediction.isVerifiedForSave) return [];
  return [...new Set(prediction.slots.map((slot) =>
    prediction.isVerifiedForSave ? slot.randomizedName : slot.originalName,
  ).filter((name): name is string => Boolean(name)))];
}
