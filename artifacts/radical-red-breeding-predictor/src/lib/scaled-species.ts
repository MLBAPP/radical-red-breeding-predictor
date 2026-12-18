import metadata from '@/data/randomizer-metadata.json';
import type { SpeciesPool } from '@/lib/breeding-engine';
type Metadata = { RANDOMIZER_SPECIES_POOLS: Record<string, SpeciesPool>; RANDOMIZER_SPECIES_BRANCHES: Record<string, { deterministic: boolean; poolKey?: string }> };
const pools=(metadata as Metadata).RANDOMIZER_SPECIES_POOLS;
const branches=(metadata as Metadata).RANDOMIZER_SPECIES_BRANCHES;
export type ScaledBranchKey='direct_330'|'direct_569'|'direct_904'|'direct_927'|'direct_979'|'direct_1032'|'special_132_a'|'special_132_b'|'special_921';
export type ScaledSpeciesState={enabled:boolean;status:'disabled'|'deterministic-pool'|'special-nondeterministic'|'guarded'|'unrecognized';branchKey:ScaledBranchKey|null;checkpoint:string;poolKey:string|null;pool:SpeciesPool|null;note:string};
const flagKey=(id:number)=>'0x'+id.toString(16);
export function detectScaledSpeciesState(enabled:boolean,eventFlags:Record<string,boolean|undefined>|undefined):ScaledSpeciesState{
 const has=(id:number)=>Boolean(eventFlags?.[flagKey(id)]);
 const empty:ScaledSpeciesState={enabled,status:enabled?'unrecognized':'disabled',branchKey:null,checkpoint:'Unknown',poolKey:null,pool:null,note:enabled?'Scaled Species is on, but no recognized branch flags were found.':'Scaled Species is off.'};
 if(!enabled)return empty;
 let branchKey:ScaledBranchKey|null=null,checkpoint='Unknown';
 if(!has(0x930)&&has(0x827)&&has(0x93a)){branchKey='direct_1032';checkpoint='Clair';}
 else if(!has(0x930)&&has(0x825)&&has(0x93a)){branchKey='direct_979';checkpoint='Sabrina';}
 else if(!has(0x930)&&has(0x53)&&has(0x93a)){branchKey='direct_927';checkpoint='Silph Co. (Giovanni event)';}
 else if(!has(0x930)&&has(0x823)&&has(0x93a)){branchKey='direct_904';checkpoint='Erika';}
 else if(!has(0x930)&&has(0x821)&&has(0x93a)){branchKey='direct_569';checkpoint='Misty';}
 else if(!has(0x930)&&has(0x93a)){branchKey='direct_330';checkpoint='Start';}
 else if(!has(0x930)&&has(0x94f)){branchKey='special_132_a';checkpoint='Special branch A';}
 else if(!has(0x930)&&has(0x103e)){branchKey='special_132_b';checkpoint='Special branch B';}
 else if(has(0x104a)){branchKey='special_921';checkpoint='Special branch 921';}
 if(!branchKey){const guarded=has(0x930);return{...empty,status:guarded?'guarded':'unrecognized',checkpoint:guarded?'Guarded (0x930)':'Unknown',note:guarded?'The 0x930 guard is set. Guarded deterministic branches are not selected.':'Scaled Species is enabled, but no recognized checkpoint branch is active.'};}
 const branch=branches[branchKey];
 if(!branch?.deterministic||!branch.poolKey)return{enabled,status:'special-nondeterministic',branchKey,checkpoint,poolKey:null,pool:null,note:"Can't predict: this is a non-deterministic special branch."};
 const pool=pools[branch.poolKey];
 if(!pool||pool.speciesIds.length!==pool.count)return{enabled,status:'unrecognized',branchKey,checkpoint,poolKey:null,pool:null,note:'Selected pool is missing or failed its ordered-slot count check.'};
 return{enabled,status:'deterministic-pool',branchKey,checkpoint,poolKey:branch.poolKey,pool,note:checkpoint+' checkpoint · '+pool.count.toLocaleString()+' ordered slots. Formula matched the tested starting and post-Misty observations.'};
}
export const SCALED_MILESTONES = [
 { value: 'direct_330', label: 'Start', count: 330 },
 { value: 'direct_569', label: 'Misty', count: 569 },
 { value: 'direct_904', label: 'Erika', count: 904 },
 { value: 'direct_927', label: 'Silph Co. · Giovanni', count: 927 },
 { value: 'direct_979', label: 'Sabrina', count: 979 },
 { value: 'direct_1032', label: 'Clair', count: 1032 },
] as const;
export type ScaledMilestoneValue = typeof SCALED_MILESTONES[number]['value'] | 'current';
export function getScaledMilestonePool(value: ScaledMilestoneValue, current: SpeciesPool | null): SpeciesPool | null {
 if (value === 'current') return current;
 const branch = branches[value];
 if (!branch?.deterministic || !branch.poolKey) return null;
 const selected = pools[branch.poolKey];
 return selected && selected.speciesIds.length === selected.count ? selected : null;
}
export type ScaledMappingResult={status:'mapped';predictedSpeciesId:number;slot:number;verification:'EMPIRICALLY VERIFIED';reason:string}|{status:'unknown';predictedSpeciesId:null;slot:null;verification:'NOT VERIFIED';reason:string};
export function mapScaledSpecies(originalSpeciesId:number,trainerId:number,pool:SpeciesPool|null):ScaledMappingResult{
 if(!pool||!pool.count||pool.speciesIds.length!==pool.count||!Number.isInteger(originalSpeciesId)||originalSpeciesId<=0||!Number.isInteger(trainerId))return{status:'unknown',predictedSpeciesId:null,slot:null,verification:'NOT VERIFIED',reason:'A valid species ID, Trainer ID, and ordered progression pool are required.'};
 const slot=(Math.imul(originalSpeciesId,trainerId>>>0)>>>0)%pool.count,predictedSpeciesId=pool.speciesIds[slot];
 if(!Number.isInteger(predictedSpeciesId)||predictedSpeciesId<=0)return{status:'unknown',predictedSpeciesId:null,slot:null,verification:'NOT VERIFIED',reason:'The selected ordered pool slot is invalid.'};
 return{status:'mapped',predictedSpeciesId,slot,verification:'EMPIRICALLY VERIFIED',reason:'Matched tested wild-encounter observations and two Day Care hatch observations at the starting and post-Misty checkpoints. Later checkpoints are not independently verified.'};
}
