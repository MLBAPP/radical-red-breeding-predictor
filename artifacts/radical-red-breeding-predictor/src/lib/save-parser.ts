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
  starterRegionValue?: number;
  scaledSpeciesEventFlags?: Record<string, boolean>;
};

const SECTOR_SIZE = 0x1000;
const REQUIRED_SECTOR_COUNT = 14;
const SAVE_SLOT_SIZE = REQUIRED_SECTOR_COUNT * SECTOR_SIZE;
const SAVE_SCAN_SIZE = SAVE_SLOT_SIZE * 2;
const SECTOR_ID_OFFSET = 0xff4;
const SAVE_INDEX_OFFSET = 0xffc;
const SECTOR_DATA_SIZE = 0x0ff4;
const SECTOR_SIGNATURE_OFFSET = 0xff8;
const SECTOR_SIGNATURE = 0x08012025;
const STARTER_REGION_SECTION_ID = 13;
const STARTER_REGION_OFFSET = 0x572;
const EVENT_FLAG_BASE = 0x0ee0;
const CFRU_EXT_FLAG_BASE = 0x0f24;
const EVENT_FLAG_IDS = [0x53,0x821,0x823,0x825,0x827,0x930,0x93a,0x940,0x94f,0x103e,0x104a,0x104e] as const;

function readEventFlag(save: DataView, id: number): boolean {
  const byte = id >= 0x900
    ? CFRU_EXT_FLAG_BASE + ((id - 0x900) >> 3)
    : EVENT_FLAG_BASE + (id >> 3);
  return ((save.getUint8(byte) >> (id & 7)) & 1) === 1;
}

type SaveSlot = {
  saveIndex: number;
  sectorOffsets: Map<number, number>;
};

function readSaveSlot(view: DataView, slotOffset: number): SaveSlot | null {
  const sectorOffsets = new Map<number, number>();
  let saveIndex: number | null = null;

  for (let physicalSector = 0; physicalSector < REQUIRED_SECTOR_COUNT; physicalSector += 1) {
    const offset = slotOffset + physicalSector * SECTOR_SIZE;
    const sectorId = view.getUint16(offset + SECTOR_ID_OFFSET, true);
    const signature = view.getUint32(offset + SECTOR_SIGNATURE_OFFSET, true);
    const sectorSaveIndex = view.getUint32(offset + SAVE_INDEX_OFFSET, true);

    if (sectorId >= REQUIRED_SECTOR_COUNT || signature !== SECTOR_SIGNATURE || sectorOffsets.has(sectorId)) {
      return null;
    }
    if (saveIndex !== null && sectorSaveIndex !== saveIndex) {
      return null;
    }

    saveIndex = sectorSaveIndex;
    sectorOffsets.set(sectorId, offset);
  }

  return sectorOffsets.size === REQUIRED_SECTOR_COUNT && saveIndex !== null
    ? { saveIndex, sectorOffsets }
    : null;
}

/**
 * Reads run metadata and the starter-region byte from the newest complete
 * Radical Red / FireRed save slot. The supplied save stays in browser memory.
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
  const slots = [
    readSaveSlot(view, 0),
    readSaveSlot(view, SAVE_SLOT_SIZE),
  ].filter((slot): slot is SaveSlot => slot !== null);

  if (!slots.length) {
    throw new Error(
      'The save is missing valid data. Choose an in-game .sav file, not a save state.',
    );
  }

  const newestSlot = slots.reduce((newest, slot) =>
    slot.saveIndex > newest.saveIndex ? slot : newest,
  );
  const sectorOffsets = newestSlot.sectorOffsets;
  const trainerInfo = sectorOffsets.get(0);
  const gameSpecificData = sectorOffsets.get(4);
  const starterRegionSection = sectorOffsets.get(STARTER_REGION_SECTION_ID);

  if (trainerInfo === undefined || gameSpecificData === undefined || starterRegionSection === undefined) {
    throw new Error('The save is missing Radical Red run settings.');
  }

  const logicalBuffer = new ArrayBuffer(REQUIRED_SECTOR_COUNT * SECTOR_DATA_SIZE);
  const logicalBytes = new Uint8Array(logicalBuffer);
  for (let sectorId = 0; sectorId < REQUIRED_SECTOR_COUNT; sectorId += 1) {
    const offset = sectorOffsets.get(sectorId);
    if (offset === undefined) throw new Error('Missing save sector.');
    logicalBytes.set(
      new Uint8Array(buffer, offset, SECTOR_DATA_SIZE),
      sectorId * SECTOR_DATA_SIZE,
    );
  }

  const logicalSave = new DataView(logicalBuffer);
  const scaledSpeciesEventFlags = Object.fromEntries(
    EVENT_FLAG_IDS.map((id) => ['0x' + id.toString(16), readEventFlag(logicalSave, id)]),
  );
  const trainerId = view.getUint32(trainerInfo + 0x00a, true);
  const scaledFlags = view.getUint8(trainerInfo + 0xf2b);
  const randomizerFlags = view.getUint8(trainerInfo + 0xf2c);
  const hardcoreFlags = view.getUint8(gameSpecificData + 0xdb2);
  const restrictedFlags = view.getUint8(gameSpecificData + 0xdc3);
  const starterRegionValue = view.getUint8(starterRegionSection + STARTER_REGION_OFFSET);

  return {
    trainerId,
    sectorCount: REQUIRED_SECTOR_COUNT,
    detectedSaveLayout: 'firered-128k',
    starterRegionValue,
    scaledSpeciesEventFlags,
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
