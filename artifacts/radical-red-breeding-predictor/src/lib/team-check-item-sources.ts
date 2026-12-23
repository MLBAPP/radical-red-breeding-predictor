import itemLocationData from '@/data/radical-red-items.json';
import heldItemData from '@/data/held-items.json';
import encounterLocationData from '@/data/encounter-locations.json';

type ItemLocationData = {
  overworld: Array<{ area: string; items: Array<{ name: string; location: string }> }>;
};
type HeldItemData = { records: Array<{ speciesId: number; speciesName: string; itemName: string }> };
type EncounterLocationData = { records: Array<{ originalSpeciesId: number; areaName: string; kind: string; method: string; timeOfDay?: string }> };

const normalize = (value: string) => value.toLowerCase().replace(/\s*\[[^\]]*\]/g, '').replace(/[^a-z0-9]/g, '');
const aliases: Record<string, string> = { dreammist: 'dreampatch' };
const canonical = (value: string) => aliases[normalize(value)] ?? normalize(value);

const overworldSources = new Map<string, string[]>();
for (const area of (itemLocationData as ItemLocationData).overworld) {
  for (const item of area.items) {
    const key = canonical(item.name);
    if (!key) continue;
    const label = item.location ? area.area + ' — ' + item.location : area.area;
    const sources = overworldSources.get(key) ?? [];
    if (!sources.includes(label)) sources.push(label);
    overworldSources.set(key, sources);
  }
}

const wildSources = new Map<string, string[]>();
const encountersBySpecies = new Map<number, Array<{ areaName: string; method: string; timeOfDay?: string }>>();
for (const record of (encounterLocationData as EncounterLocationData).records) {
  if (record.kind !== 'wild') continue;
  const sources = encountersBySpecies.get(record.originalSpeciesId) ?? [];
  sources.push(record);
  encountersBySpecies.set(record.originalSpeciesId, sources);
}
for (const held of (heldItemData as HeldItemData).records) {
  const key = canonical(held.itemName);
  if (!key) continue;
  for (const encounter of encountersBySpecies.get(held.speciesId) ?? []) {
    const label = 'Wild-held by ' + held.speciesName + ' — ' + encounter.areaName +
      (encounter.timeOfDay ? ' (' + encounter.timeOfDay + ')' : '') +
      (encounter.method ? ' · ' + encounter.method : '');
    const sources = wildSources.get(key) ?? [];
    if (!sources.includes(label)) sources.push(label);
    wildSources.set(key, sources);
  }
}

/**
 * Explain where an item can be collected in the current Radical Red data set.
 * Save inventory remains the ownership source; these are acquisition leads,
 * not claims that the item has already been collected.
 */
export function getTeamCheckItemAcquisitionSources(itemKey: string, limit = 3): string[] {
  const key = canonical(itemKey);
  const sources = [...(overworldSources.get(key) ?? []), ...(wildSources.get(key) ?? [])];
  return [...new Set(sources)].slice(0, Math.max(0, limit));
}
