export type RadicalRedSaveFlags = {
  speciesRandomizer: boolean; scaledSpeciesRandomizer: boolean; abilityRandomizer: boolean;
  learnsetRandomizer: boolean; hardcore: boolean; restricted: boolean;
};
export type RadicalRedSaveAnalysis = {
  trainerId: number; flags: RadicalRedSaveFlags; detectedSaveLayout: 'firered-128k';
  sectorCount: number; scaledSpeciesEventFlags?: Record<string, boolean | undefined>;
};
const SECTOR_SIZE=0x1000, SECTOR_DATA_SIZE=0x0ff4, SAVE_SCAN_SIZE=0x1c000;
const SECTOR_ID_OFFSET=0xff4, SAVE_INDEX_OFFSET=0xffc, REQUIRED_SECTOR_COUNT=14;
const EVENT_FLAG_BASE=0x0ee0;
const EVENT_FLAG_IDS=[0x53,0x821,0x823,0x825,0x827,0x930,0x93a,0x940,0x94f,0x103e,0x104a,0x104e] as const;
function latestSectorOffset(view:DataView,sectorId:number):number {
 let latestOffset=-1,latestSaveIndex=-1;
 for(let offset=0;offset<SAVE_SCAN_SIZE;offset+=SECTOR_SIZE){
  const id=view.getUint16(offset+SECTOR_ID_OFFSET,true),index=view.getUint32(offset+SAVE_INDEX_OFFSET,true);
  if(id===sectorId&&index>latestSaveIndex){latestOffset=offset;latestSaveIndex=index;}
 }
 return latestOffset;
}
function readEventFlag(save:DataView,id:number):boolean|undefined {
 // Radical Red/CFRU stores flags 0x900+ in a separate EWRAM array, not in FireRed's ordinary event-flag block.
 // This raw .sav parser has not yet located that array's serialized representation, so never report those flags as false.
 if(id>=0x900)return undefined;
 const byte=EVENT_FLAG_BASE+(id>>3),bit=id&7;
 return ((save.getUint8(byte)>>bit)&1)===1;
}
export function parseRadicalRedSave(buffer:ArrayBuffer):RadicalRedSaveAnalysis {
 if(buffer.byteLength<SAVE_SCAN_SIZE) throw new Error('This file is too small to be a Radical Red / FireRed save file.');
 const view=new DataView(buffer),offsets=new Map<number,number>();
 for(let id=0;id<REQUIRED_SECTOR_COUNT;id++){
  const offset=latestSectorOffset(view,id);
  if(offset<0) throw new Error('The save is missing required data. Choose an in-game .sav file, not a save state.');
  offsets.set(id,offset);
 }
 const trainerInfo=offsets.get(0),gameSpecific=offsets.get(4);
 if(trainerInfo===undefined||gameSpecific===undefined) throw new Error('The save is missing Radical Red run settings.');
 // Event flags are addressed in the reconstructed logical save spanning all sectors.
 const logicalBuffer=new ArrayBuffer(REQUIRED_SECTOR_COUNT*SECTOR_DATA_SIZE),logicalBytes=new Uint8Array(logicalBuffer);
 for(let id=0;id<REQUIRED_SECTOR_COUNT;id++){
  const offset=offsets.get(id);
  if(offset===undefined) throw new Error('Missing save sector.');
  logicalBytes.set(new Uint8Array(buffer,offset,SECTOR_DATA_SIZE),id*SECTOR_DATA_SIZE);
 }
 const logicalSave=new DataView(logicalBuffer);
 const scaledSpeciesEventFlags=Object.fromEntries(EVENT_FLAG_IDS.map(id=>['0x'+id.toString(16),readEventFlag(logicalSave,id)]));
 const trainerId=view.getUint32(trainerInfo+0x00a,true);
 const scaledFlags=view.getUint8(trainerInfo+0xf2b),randomizerFlags=view.getUint8(trainerInfo+0xf2c);
 const hardcoreFlags=view.getUint8(gameSpecific+0xdb2),restrictedFlags=view.getUint8(gameSpecific+0xdc3);
 return {trainerId,sectorCount:REQUIRED_SECTOR_COUNT,detectedSaveLayout:'firered-128k',scaledSpeciesEventFlags,
  flags:{speciesRandomizer:(randomizerFlags&1)!==0,scaledSpeciesRandomizer:(scaledFlags&4)!==0,
   learnsetRandomizer:(randomizerFlags&2)!==0,abilityRandomizer:(randomizerFlags&4)!==0,
   hardcore:(hardcoreFlags&0x10)!==0,restricted:(restrictedFlags&0x40)!==0}};
}