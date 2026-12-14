import speciesData from '@/data/species.json';
import {
  POOL_NORMAL,
  POOL_RESTRICTED,
  randomizeAbility,
} from '@/lib/radicalRedAbilities.js';
import type { SpeciesRecord } from '@/lib/breeding-engine';
import type { RadicalRedSaveAnalysis } from '@/lib/save-parser';
import type { LoadedSave } from '@/contexts/save-context';

const VERIFIED_TRAINER_ID = 3680165854;

export type AbilitySlotResult = {
  slot: 'Primary' | 'Secondary' | 'Hidden';
  originalId: number | null;
  originalName: string | null;
  randomizedId: number | null;
  randomizedName: string | null;
};

export type AbilityPrediction = {
  slots: AbilitySlotResult[];
  isVerifiedForSave: boolean;
  randomizationEnabled: boolean;
  selectedPool: 'restricted' | 'normal' | null;
  verificationNote: string | null;
};

const abilities = (
  speciesData as SpeciesRecord[]
).reduce<Map<number, string>>((index, species) => {
  for (const [slotIndex, abilityId] of (
    species.regularAbilityIds ?? []
  ).entries()) {
    const name = species.regularAbilities?.[slotIndex];
    if (name) index.set(abilityId, name);
  }
  if (species.hiddenAbilityId && species.hiddenAbility) {
    index.set(species.hiddenAbilityId, species.hiddenAbility);
  }
  return index;
}, new Map());

export function getAbilityPrediction(
  species: SpeciesRecord,
  loadedSave: LoadedSave | null,
): AbilityPrediction {
  const save: RadicalRedSaveAnalysis | null = loadedSave?.analysis ?? null;
  const enabled = save?.flags.abilityRandomizer === true;
  const restricted = save?.flags.restricted === true;
  const selectedPool = save ? (restricted ? 'restricted' : 'normal') : null;
  const pool = restricted ? POOL_RESTRICTED : POOL_NORMAL;
  const verifiedForSave = Boolean(
    enabled &&
      restricted &&
      save?.trainerId === VERIFIED_TRAINER_ID &&
      loadedSave?.versionConfirmed === true,
  );
  const originalIds: Array<number | null> = [
    species.regularAbilityIds?.[0] ?? null,
    species.regularAbilityIds?.[1] ?? null,
    species.hiddenAbilityId ?? null,
  ];
  const slotNames: AbilitySlotResult['slot'][] = [
    'Primary',
    'Secondary',
    'Hidden',
  ];
  const slots = originalIds.map((originalId, index) => {
    const originalName = originalId !== null
      ? abilities.get(originalId) ?? null
      : null;
    const randomizedId =
      verifiedForSave && save && originalId !== null
        ? randomizeAbility(originalId, species.id, save.trainerId, pool)
        : null;
    return {
      slot: slotNames[index],
      originalId,
      originalName,
      randomizedId,
      randomizedName: randomizedId
        ? abilities.get(randomizedId) ?? null
        : null,
    };
  });

  return {
    slots,
    isVerifiedForSave: verifiedForSave,
    randomizationEnabled: enabled,
    selectedPool,
    verificationNote: enabled
      ? verifiedForSave
        ? 'Matches all 2,917 reference mappings for this Trainer ID and the Restricted pool. Other Trainer IDs and Normal-pool results are not verified.'
        : 'Randomized abilities are not verified for this Trainer ID and pool. Original slot abilities are shown only as reference.'
      : null,
  };
}
