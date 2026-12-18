import abilityData from '@/data/ability-randomization.json';
import {
  POOL_NORMAL,
  POOL_RESTRICTED,
  randomizeAbility,
} from '@/lib/radicalRedAbilities.js';
import type { SpeciesRecord } from '@/lib/breeding-engine';
import type { RadicalRedSaveAnalysis } from '@/lib/save-parser';
import type { LoadedSave } from '@/contexts/save-context';

type AbilityData = {
  abilityNames: Record<string, string>;
};

const abilityNames = (abilityData as AbilityData).abilityNames;

export type AbilitySlotResult = {
  slot: 'Primary' | 'Secondary' | 'Hidden';
  originalId: number;
  originalName: string;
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

export function getAbilityPrediction(
  species: SpeciesRecord,
  loadedSave: LoadedSave | null,
): AbilityPrediction {
  const save: RadicalRedSaveAnalysis | null = loadedSave?.analysis ?? null;
  const enabled = save?.flags.abilityRandomizer === true;
  const restricted = save?.flags.restricted === true;
  const selectedPool = save ? (restricted ? 'restricted' : 'normal') : null;
  const pool = restricted ? POOL_RESTRICTED : POOL_NORMAL;
  // The formula uses the Trainer ID stored in the uploaded save. The verified
  // Restricted pool has been matched against observations from this current run;
  // never bind predictions to a single historical Trainer ID.
  const verifiedForSave = Boolean(
    enabled && restricted && save && loadedSave?.versionConfirmed === true,
  );

  const availableSlots: Array<{
    slot: AbilitySlotResult['slot'];
    originalId: number | null | undefined;
  }> = [
    { slot: 'Primary', originalId: species.regularAbilityIds?.[0] },
    { slot: 'Secondary', originalId: species.regularAbilityIds?.[1] },
    { slot: 'Hidden', originalId: species.hiddenAbilityId },
  ];

  const slots: AbilitySlotResult[] = availableSlots.flatMap(({ slot, originalId }) => {
    // A missing slot is not an ability and should not be shown as N/A.
    if (originalId == null) return [];
    const originalName = abilityNames[String(originalId)];
    // Avoid presenting a broken ID/name lookup as a real ability.
    if (!originalName) return [];

    const randomizedId = verifiedForSave && save
      ? randomizeAbility(originalId, species.id, save.trainerId, pool)
      : null;
    const randomizedName = randomizedId == null
      ? null
      : abilityNames[String(randomizedId)] ?? null;

    return [{
      slot,
      originalId,
      originalName,
      randomizedId,
      randomizedName,
    }];
  });

  return {
    slots,
    isVerifiedForSave: verifiedForSave,
    randomizationEnabled: enabled,
    selectedPool,
    verificationNote: enabled
      ? verifiedForSave
        ? 'Restricted-pool formula matched the observed ability slots from this uploaded save.'
        : 'Randomized ability mapping is not verified for this Trainer ID and pool.'
      : null,
  };
}
