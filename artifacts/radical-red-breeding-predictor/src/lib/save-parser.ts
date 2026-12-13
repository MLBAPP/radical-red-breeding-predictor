export type RadicalRedSaveFlags = {
  speciesRandomizer: boolean;
  scaledSpeciesRandomizer: boolean;
  abilityRandomizer: boolean;
  learnsetRandomizer: boolean;
  hardcore: boolean;
  restricted: boolean;
};

export type RadicalRedSaveAnalysis = {
  trainerId: number;
  flags: RadicalRedSaveFlags;
  detectedSaveLayout: 'firered-128k';
  sectorCount: number;
};

const SECTOR_SIZE = 0x1000;
const SAVE_SCAN_SIZE = 0x1c000;
const SECTOR_ID_OFFSET = 0xff4;
const SAVE_INDEX_OFFSET = 0xffc;
const REQUIRED_SECTOR_COUNT = 14;

function latestSectorOffset(view: DataView, sectorId: number): number {
  let latestOffset = -1;
  let latestSaveIndex = -1;

  for (let offset = 0; offset < SAVE_SCAN_SIZE; offset += SECTOR_SIZE) {
    const id = view.getUint16(offset + SECTOR_ID_OFFSET, true);
    const saveIndex = view.getUint32(offset + SAVE_INDEX_OFFSET, true);

    if (id === sectorId && saveIndex > latestSaveIndex) {
      latestOffset = offset;
      latestSaveIndex = saveIndex;
    }
  }

  return latestOffset;
}

/**
 * Reads only the run metadata used by the Radical Red v4.1 Dex save reader.
 * The supplied save stays in memory in the browser; no bytes are uploaded.
 */
export function parseRadicalRedSave(
  buffer: ArrayBuffer,
): RadicalRedSaveAnalysis {
  if (buffer.byteLength < SAVE_SCAN_SIZE) {
    throw new Error(
      'This file is too small to be a Radical Red / FireRed save file.',
    );
  }

  const view = new DataView(buffer);
  const sectorOffsets = new Map<number, number>();

  for (let sectorId = 0; sectorId < REQUIRED_SECTOR_COUNT; sectorId += 1) {
    const offset = latestSectorOffset(view, sectorId);
    if (offset < 0) {
      throw new Error(
        'The save is missing required data. Choose an in-game .sav file, not a save state.',
      );
    }
    sectorOffsets.set(sectorId, offset);
  }

  const trainerInfo = sectorOffsets.get(0);
  const gameSpecificData = sectorOffsets.get(4);

  if (trainerInfo === undefined || gameSpecificData === undefined) {
    throw new Error('The save is missing Radical Red run settings.');
  }

  const trainerId = view.getUint32(trainerInfo + 0x00a, true);
  const scaledFlags = view.getUint8(trainerInfo + 0xf2b);
  const randomizerFlags = view.getUint8(trainerInfo + 0xf2c);
  const hardcoreFlags = view.getUint8(gameSpecificData + 0xdb2);
  const restrictedFlags = view.getUint8(gameSpecificData + 0xdc3);

  return {
    trainerId,
    sectorCount: REQUIRED_SECTOR_COUNT,
    detectedSaveLayout: 'firered-128k',
    flags: {
      speciesRandomizer: (randomizerFlags & 0x01) !== 0,
      scaledSpeciesRandomizer: (scaledFlags & 0x04) !== 0,
      learnsetRandomizer: (randomizerFlags & 0x02) !== 0,
      abilityRandomizer: (randomizerFlags & 0x04) !== 0,
      hardcore: (hardcoreFlags & 0x10) !== 0,
      restricted: (restrictedFlags & 0x40) !== 0,
    },
  };
}
