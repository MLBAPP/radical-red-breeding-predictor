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
  scaledSpeciesEventFlags?: Record<string, boolean>;
};

const SECTOR_SIZE = 0x1000;
const SAVE_SCAN_SIZE = 0x1c000;
const SECTOR_ID_OFFSET = 0xff4;
const SAVE_INDEX_OFFSET = 0xffc;
const REQUIRED_SECTOR_COUNT = 14;
const SECTOR_DATA_SIZE = 0x0ff4;
const EVENT_FLAG_BASE = 0x0ee0;
const CFRU_EXT_FLAG_BASE = 0x0f24;
const EVENT_FLAG_IDS = [0x53,0x821,0x823,0x825,0x827,0x930,0x93a,0x940,0x94f,0x103e,0x104a,0x104e] as const;
function readEventFlag(save: DataView, id: number): boolean {
 const byte=id>=0x900?CFRU_EXT_FLAG_BASE+((id-0x900)>>3):EVENT_FLAG_BASE+(id>>3);
 return ((save.getUint8(byte)>>(id&7))&1)===1;
}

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

  const logicalBuffer=new ArrayBuffer(REQUIRED_SECTOR_COUNT*SECTOR_DATA_SIZE);
  const logicalBytes=new Uint8Array(logicalBuffer);
  for(let sectorId=0;sectorId<REQUIRED_SECTOR_COUNT;sectorId+=1){const offset=sectorOffsets.get(sectorId);if(offset===undefined)throw new Error('Missing save sector.');logicalBytes.set(new Uint8Array(buffer,offset,SECTOR_DATA_SIZE),sectorId*SECTOR_DATA_SIZE);}
  const logicalSave=new DataView(logicalBuffer);
  const scaledSpeciesEventFlags=Object.fromEntries(EVENT_FLAG_IDS.map(id=>['0x'+id.toString(16),readEventFlag(logicalSave,id)]));
  const trainerId = view.getUint32(trainerInfo + 0x00a, true);
  const scaledFlags = view.getUint8(trainerInfo + 0xf2b);
  const randomizerFlags = view.getUint8(trainerInfo + 0xf2c);
  const hardcoreFlags = view.getUint8(gameSpecificData + 0xdb2);
  const restrictedFlags = view.getUint8(gameSpecificData + 0xdc3);

  return {
    trainerId,
    sectorCount: REQUIRED_SECTOR_COUNT,
    detectedSaveLayout: 'firered-128k',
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
