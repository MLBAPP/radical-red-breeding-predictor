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

/** Returns every named randomized level-up move available by the requested level.
 * Status moves must be retained: they can still create meaningful encounter threats.
 */
export function getRandomizedLevelUpMoves(
  pokemon: SpeciesRecord,
  level: number,
  save: LoadedSave,
): string[] {
  // Species data and learnset exports use different apostrophe glyphs for some forms
  // (for example Farfetch’d vs Farfetch'd). Match exact keys first, then use a
  // punctuation-normalized lookup so valid randomized learnsets are not discarded.
  const normalizeSpeciesKey = (name: string) =>
    name.normalize('NFKC').replace(/[’‘`]/g, "'").replace(/[‐‑‒–—]/g, '-').toLowerCase();
  const exact = learnsets.species[pokemon.name];
  const normalizedName = normalizeSpeciesKey(pokemon.name);
  const matchedKey = exact
    ? pokemon.name
    : Object.keys(learnsets.species).find(
        (key) => normalizeSpeciesKey(key) === normalizedName,
      );
  const original = exact ?? (matchedKey ? learnsets.species[matchedKey] : undefined);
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
    .filter((name): name is string => Boolean(name));
}

/** Damaging subset retained for damage calculations. */
export function getRandomizedLevelUpAttacks(
  pokemon: SpeciesRecord,
  level: number,
  save: LoadedSave,
): string[] {
  return getRandomizedLevelUpMoves(pokemon, level, save).filter((name) => {
    const move = getRadicalRedMoveData(name);
    return Boolean(move && move.power > 0 && move.category !== 'Status');
  });
}

/** All possible save-mapped abilities for this species; unknown mappings stay unknown. */
/**
 * Returns every move that can occupy a DexNav-generated four-move set.
 * The game starts with the normal four most recent level-up moves; when the
 * Search Level roll succeeds, one mapped Egg Move replaces slot zero.
 * Search Level is not currently exposed by the save parser, so all mapped
 * Egg Moves are included as possible alternatives (a conservative superset).
 */
export function getRandomizedDexNavPossibleMoves(
  pokemon: SpeciesRecord,
  level: number,
  save: LoadedSave,
): string[] {
  const levelMoves = getRandomizedLevelUpMoves(pokemon, level, save).slice(-4);
  const normalizeSpeciesKey = (name: string) =>
    name.normalize('NFKC').replace(/[’‘`]/g, "'").replace(/[‐‑‒–—]/g, '-').toLowerCase();
  const exact = learnsets.species[pokemon.name];
  const normalizedName = normalizeSpeciesKey(pokemon.name);
  const matchedKey = exact
    ? pokemon.name
    : Object.keys(learnsets.species).find((key) => normalizeSpeciesKey(key) === normalizedName);
  const original = exact ?? (matchedKey ? learnsets.species[matchedKey] : undefined);
  if (!original) return levelMoves;
  const mapped = getMappedLearnset(
    original,
    pokemon.id,
    save.analysis.trainerId,
    save.analysis.flags.learnsetRandomizer,
    save.analysis.flags.restricted,
  );
  const legal = filterHardcoreLearnset(mapped, learnsets.moves, save.analysis.flags.hardcore);
  const eggMoves = [...new Set((legal?.e ?? [])
    .map((moveId) => learnsets.moves[String(moveId)])
    .filter((name): name is string => Boolean(name)))];
  return [...new Set([...levelMoves, ...eggMoves])];
}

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
