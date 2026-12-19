import abilityData from '@/data/ability-randomization.json';
import {
  POOL_NORMAL,
  POOL_RESTRICTED,
  randomizeAbility,
} from '@/lib/radicalRedAbilities.js';
import { applyHardcoreAbilityReplacement } from '@/lib/hardcore-rules';
import type { SpeciesRecord } from '@/lib/breeding-engine';
import type { RadicalRedSaveAnalysis } from '@/lib/save-parser';
import type { LoadedSave } from '@/contexts/save-context';

type AbilityData = {
  abilityNames: Record<string, string>;
};

const abilityNames = (abilityData as AbilityData).abilityNames;
const abilityIdsByName = Object.fromEntries(
  Object.entries(abilityNames).map(([id, name]) => [name, Number(id)]),
) as Record<string, number>;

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
  const hardcore = save?.flags.hardcore === true;
  const selectedPool = save ? (restricted ? 'restricted' : 'normal') : null;
  const pool = restricted ? POOL_RESTRICTED : POOL_NORMAL;
  const verifiedForSave = Boolean(
    enabled && restricted && save && loadedSave?.versionConfirmed === true,
  );
  const applyHardcore = hardcore && (!enabled || verifiedForSave);

  const availableSlots: Array<{
    slot: AbilitySlotResult['slot'];
    originalId: number | null | undefined;
  }> = [
    { slot: 'Primary', originalId: species.regularAbilityIds?.[0] },
    { slot: 'Secondary', originalId: species.regularAbilityIds?.[1] },
    { slot: 'Hidden', originalId: species.hiddenAbilityId },
  ];

  const slots: AbilitySlotResult[] = availableSlots.flatMap(({ slot, originalId }) => {
    if (originalId == null) return [];
    const originalName = abilityNames[String(originalId)];
    if (!originalName) return [];

    const randomizedBaseId = verifiedForSave && save
      ? randomizeAbility(originalId, species.id, save.trainerId, pool)
      : originalId;
    const randomizedBaseName = abilityNames[String(randomizedBaseId)] ?? originalName;
    const finalName = applyHardcore
      ? applyHardcoreAbilityReplacement(randomizedBaseName, species.name)
      : (verifiedForSave ? randomizedBaseName : null);
    const finalId = finalName == null ? null : (abilityIdsByName[finalName] ?? randomizedBaseId);

    return [{
      slot,
      originalId,
      originalName,
      randomizedId: finalId,
      randomizedName: finalName,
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
