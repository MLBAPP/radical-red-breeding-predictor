export type RadicalRedSaveFlags = {
  speciesRandomizer: boolean;
  scaledSpeciesRandomizer: boolean;
  abilityRandomizer: boolean;
  learnsetRandomizer: boolean;
  hardcore: boolean;
  restricted: boolean;
};

export type RadicalRedSavedPokemon = {
  personality: number;
  originalTrainerId: number;
  speciesDexNumber: number;
  heldItemId: number;
  experience: number;
  ppBonuses: number[];
  moveIds: number[];
  movePp: number[];
  evs: { hp: number; atk: number; def: number; spe: number; spa: number; spd: number };
  ivs: { hp: number; atk: number; def: number; spe: number; spa: number; spd: number };
  level: number;
  currentHp: number;
  maxHp: number;
  natureIndex: number;
  abilitySlot: 0 | 1;
  hiddenAbility: boolean;
};

export type RadicalRedSavedItem = { itemId: number; quantity: number };

export type RadicalRedSaveAnalysis = {
  trainerId: number;
  playerName: string;
  flags: RadicalRedSaveFlags;
  detectedSaveLayout: 'firered-128k';
  sectorCount: number;
  starterRegionValue?: number;
  scaledSpeciesEventFlags?: Record<string, boolean>;
  partyPokemon: RadicalRedSavedPokemon[];
  pcPokemon: RadicalRedSavedPokemon[];
  inventoryItems: RadicalRedSavedItem[];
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


const POKEMON_SUBSTRUCTURE_ORDERS = [
  'GAEM', 'GAME', 'GEAM', 'GEMA', 'GMAE', 'GMEA',
  'AGEM', 'AGME', 'AEGM', 'AEMG', 'AMGE', 'AMEG',
  'EGAM', 'EGMA', 'EAGM', 'EAMG', 'EMGA', 'EMAG',
  'MGAE', 'MGEA', 'MAGE', 'MAEG', 'MEGA', 'MEAG',
] as const;

/** Decode the encrypted 48-byte Gen III Pokémon payload and its party stats. */
function decodePartyPokemon(view: DataView, offset: number, inParty = true): RadicalRedSavedPokemon | null {
  const personality = view.getUint32(offset, true);
  const originalTrainerId = view.getUint32(offset + 4, true);
  const checksum = view.getUint16(offset + 0x1c, true);
  const key = (personality ^ originalTrainerId) >>> 0;
  const encrypted = new DataView(view.buffer, view.byteOffset + offset + 0x20, 48);
  const decrypted = new ArrayBuffer(48);
  const data = new DataView(decrypted);
  let checksumTotal = 0;
  for (let word = 0; word < 12; word += 1) {
    const value = (encrypted.getUint32(word * 4, true) ^ key) >>> 0;
    data.setUint32(word * 4, value, true);
    checksumTotal = (checksumTotal + (value & 0xffff) + (value >>> 16)) & 0xffff;
  }
  if (checksumTotal !== checksum) return null;

  const order = POKEMON_SUBSTRUCTURE_ORDERS[personality % 24];
  const parts: Record<string, DataView> = {};
  for (let block = 0; block < 4; block += 1) {
    parts[order[block]] = new DataView(decrypted, block * 12, 12);
  }
  const growth = parts.G, attacks = parts.A, effort = parts.E, misc = parts.M;
  const speciesDexNumber = growth.getUint16(0, true);
  if (!speciesDexNumber) return null;
  const packedIvs = misc.getUint32(4, true);
  const level = inParty ? view.getUint8(offset + 0x54) : 5;
  if (inParty && (level < 1 || level > 100)) return null;
  return {
    personality,
    originalTrainerId,
    speciesDexNumber,
    heldItemId: growth.getUint16(2, true),
    experience: growth.getUint32(4, true),
    ppBonuses: [0, 1, 2, 3].map((index) => (growth.getUint8(9) >>> (index * 2)) & 3),
    moveIds: [0, 1, 2, 3].map((index) => attacks.getUint16(index * 2, true)),
    movePp: [0, 1, 2, 3].map((index) => attacks.getUint8(8 + index)),
    evs: {
      hp: effort.getUint8(0), atk: effort.getUint8(1), def: effort.getUint8(2),
      spe: effort.getUint8(3), spa: effort.getUint8(4), spd: effort.getUint8(5),
    },
    ivs: {
      hp: packedIvs & 31, atk: (packedIvs >>> 5) & 31, def: (packedIvs >>> 10) & 31,
      spe: (packedIvs >>> 15) & 31, spa: (packedIvs >>> 20) & 31, spd: (packedIvs >>> 25) & 31,
    },
    level,
    currentHp: inParty ? view.getUint16(offset + 0x56, true) : 0,
    maxHp: inParty ? view.getUint16(offset + 0x58, true) : 0,
    natureIndex: personality % 25,
    abilitySlot: (personality & 1) as 0 | 1,
    hiddenAbility: ((packedIvs >>> 31) & 1) === 1,
  };
}

function decodeTrainerName(view: DataView, offset: number): string {
  const chars: string[] = [];
  for (let index = 0; index < 7; index += 1) {
    const code = view.getUint8(offset + index);
    if (code === 0xff) break;
    if (code === 0x00) chars.push(' ');
    else if (code >= 0xbb && code <= 0xd4) chars.push(String.fromCharCode(65 + code - 0xbb));
    else if (code >= 0xd5 && code <= 0xee) chars.push(String.fromCharCode(97 + code - 0xd5));
    else if (code >= 0xa1 && code <= 0xaa) chars.push(String(code - 0xa1));
    else if (code === 0xab) chars.push('!');
    else if (code === 0xac) chars.push('?');
    else if (code === 0xad) chars.push('.');
    else if (code === 0xae) chars.push('-');
    else if (code === 0xb8) chars.push(',');
    else chars.push('');
  }
  return chars.join('').trim() || 'Trainer';
}

function readPartyPokemon(view: DataView, sectionOffset: number): RadicalRedSavedPokemon[] {
  // FireRed/Radical Red SaveBlock1 section 1: count at 0x34, six 100-byte party records at 0x38.
  const count = Math.min(6, view.getUint8(sectionOffset + 0x34));
  const result: RadicalRedSavedPokemon[] = [];
  for (let index = 0; index < count; index += 1) {
    const pokemon = decodePartyPokemon(view, sectionOffset + 0x38 + index * 100);
    if (pokemon) result.push(pokemon);
  }
  return result;
}



function readInventoryItems(view: DataView, sectionOffset: number): RadicalRedSavedItem[] {
  const result: RadicalRedSavedItem[] = [];
  const readSlots = (offset: number, slotCount: number) => {
    for (let index = 0; index < slotCount; index += 1) {
      const itemId = view.getUint16(sectionOffset + offset + index * 4, true);
      const quantity = view.getUint16(sectionOffset + offset + index * 4 + 2, true);
      if (itemId > 0 && quantity > 0) result.push({ itemId, quantity });
    }
  };
  // FireRed SaveBlock1: PC item storage and the regular bag item pocket.
  readSlots(0x298, 30);
  readSlots(0x310, 42);
  return result;
}

function readPcPokemon(view: DataView, sectorOffsets: Map<number, number>): RadicalRedSavedPokemon[] {
  // FireRed's PokemonStorage begins with currentBox, followed by 14 × 30
  // encrypted 80-byte BoxPokemon records spread across save sections 5–13.
  const storage = new Uint8Array(9 * SECTOR_DATA_SIZE);
  for (let sectionId = 5; sectionId <= 13; sectionId += 1) {
    const sourceOffset = sectorOffsets.get(sectionId);
    if (sourceOffset === undefined) return [];
    storage.set(new Uint8Array(view.buffer, view.byteOffset + sourceOffset, SECTOR_DATA_SIZE), (sectionId - 5) * SECTOR_DATA_SIZE);
  }
  const storageView = new DataView(storage.buffer);
  const result: RadicalRedSavedPokemon[] = [];
  const firstBoxOffset = 4;
  for (let index = 0; index < 14 * 30; index += 1) {
    const pokemon = decodePartyPokemon(storageView, firstBoxOffset + index * 80, false);
    if (pokemon) result.push(pokemon);
  }
  return result;
}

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
  const teamItemsSection = sectorOffsets.get(1);

  if (trainerInfo === undefined || gameSpecificData === undefined || starterRegionSection === undefined || teamItemsSection === undefined) {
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
    playerName: decodeTrainerName(view, trainerInfo),
    sectorCount: REQUIRED_SECTOR_COUNT,
    detectedSaveLayout: 'firered-128k',
    starterRegionValue,
    scaledSpeciesEventFlags,
    partyPokemon: readPartyPokemon(view, teamItemsSection),
    pcPokemon: readPcPokemon(view, sectorOffsets),
    inventoryItems: readInventoryItems(view, teamItemsSection),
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
