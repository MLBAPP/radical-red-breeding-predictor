import type { SpeciesRecord } from '@/lib/breeding-engine';
import type { LoadedSave } from '@/contexts/save-context';
import { calculateRadicalRedDamage } from '@/lib/radical-red-damage';
import {
  getPotentialRandomizedAbilities,
  getRandomizedLevelUpAttacks,
} from '@/lib/nuzlocke-threat-data';

export type ThreatTeamMember = {
  species: SpeciesRecord;
  level: number;
};

export type WildThreatResult = {
  speciesId: number;
  rating: 'green' | 'yellow' | 'red' | 'unknown';
  bestMemberId: number | null;
  bestMemberName: string | null;
  worstHitPercent: number | null;
  criticalHitPercent: number | null;
  turnsToKnockOut: number | null;
  score: number | null;
};

type MemberScore = {
  member: ThreatTeamMember;
  incoming: number;
  critical: number;
  outgoing: number;
  turns: number;
  speedDisadvantage: boolean;
  score: number;
};

function abilitiesFor(species: SpeciesRecord, save: LoadedSave): string[] {
  return getPotentialRandomizedAbilities(species, save);
}

/** Evaluates a randomized wild species against only the team supplied by the caller. */
function calculateWildThreatUncached(
  wild: SpeciesRecord,
  wildLevel: number,
  team: ThreatTeamMember[],
  save: LoadedSave,
): WildThreatResult {
  if (!team.length) return unknownResult(wild.id);
  const wildMoves = getRandomizedLevelUpAttacks(wild, wildLevel, save);
  const wildAbilities = abilitiesFor(wild, save);
  if (!wildMoves.length || !wildAbilities.length) return unknownResult(wild.id);

  const scored: MemberScore[] = [];
  for (const member of team) {
    const teamMoves = getRandomizedLevelUpAttacks(member.species, member.level, save);
    const teamAbilities = abilitiesFor(member.species, save);
    if (!teamMoves.length || !teamAbilities.length) continue;

    let bestAbilityScore: MemberScore | null = null;
    for (const teamAbility of teamAbilities) {
      let incoming = 0;
      let critical = 0;
      let incomingSpeedLoss = false;
      for (const wildAbility of wildAbilities) {
        for (const move of wildMoves) {
          const hit = calculateRadicalRedDamage({
            attacker: wild.name,
            defender: member.species.name,
            move,
            attackerLevel: wildLevel,
            defenderLevel: member.level,
            attackerAbility: wildAbility,
            defenderAbility: teamAbility,
          });
          if (hit && hit.maxPercent > incoming) {
            incoming = hit.maxPercent;
            incomingSpeedLoss = hit.attackerSpeed > hit.defenderSpeed;
          }
          const crit = calculateRadicalRedDamage({
            attacker: wild.name,
            defender: member.species.name,
            move,
            attackerLevel: wildLevel,
            defenderLevel: member.level,
            attackerAbility: wildAbility,
            defenderAbility: teamAbility,
            critical: true,
          });
          if (crit) critical = Math.max(critical, crit.maxPercent);
        }
      }

      let outgoing = Number.POSITIVE_INFINITY;
      let wildHp = 0;
      for (const wildAbility of wildAbilities) {
        let bestAgainstAbility = 0;
        for (const move of teamMoves) {
          const hit = calculateRadicalRedDamage({
            attacker: member.species.name,
            defender: wild.name,
            move,
            attackerLevel: member.level,
            defenderLevel: wildLevel,
            attackerAbility: teamAbility,
            defenderAbility: wildAbility,
          });
          if (hit) {
            bestAgainstAbility = Math.max(bestAgainstAbility, hit.maxDamage);
            wildHp = hit.defenderMaxHP;
          }
        }
        outgoing = Math.min(outgoing, bestAgainstAbility);
      }
      if (!Number.isFinite(outgoing)) outgoing = 0;
      const turns = outgoing > 0 ? Math.ceil(wildHp / outgoing) : Number.POSITIVE_INFINITY;
      const score = incoming + Math.max(0, turns - 1) * 18 + (incomingSpeedLoss && incoming >= 35 ? 12 : 0);
      const candidate: MemberScore = {
        member, incoming, critical, outgoing, turns,
        speedDisadvantage: incomingSpeedLoss, score,
      };
      if (!bestAbilityScore || candidate.score < bestAbilityScore.score) bestAbilityScore = candidate;
    }
    if (bestAbilityScore) scored.push(bestAbilityScore);
  }

  if (!scored.length) return unknownResult(wild.id);
  scored.sort((a, b) => a.score - b.score);
  const best = scored[0];
  const rating: WildThreatResult['rating'] =
    best.incoming >= 100 || best.incoming > 50 || best.outgoing <= 0
      ? 'red'
      : best.turns >= 2 || best.critical >= 50 || (best.speedDisadvantage && best.incoming >= 35)
        ? 'yellow'
        : 'green';

  return {
    speciesId: wild.id,
    rating,
    bestMemberId: best.member.species.id,
    bestMemberName: best.member.species.name,
    worstHitPercent: best.incoming,
    criticalHitPercent: best.critical,
    turnsToKnockOut: Number.isFinite(best.turns) ? best.turns : null,
    score: best.score,
  };
}

// Threat evaluation is expensive, so retain results for the lifetime of the loaded save.
// React state changes (marking encounters, expanding routes, opening details) must not
// repeat the same damage calculations for an unchanged wild/team matchup.
const threatCache = new WeakMap<LoadedSave, Map<string, WildThreatResult>>();

export function evaluateWildThreat(
  wild: SpeciesRecord,
  wildLevel: number,
  team: ThreatTeamMember[],
  save: LoadedSave,
): WildThreatResult {
  let cache = threatCache.get(save);
  if (!cache) {
    cache = new Map<string, WildThreatResult>();
    threatCache.set(save, cache);
  }
  const teamKey = team.map((member) => member.species.id + ':' + member.level).join(',');
  const key = wild.id + ':' + wildLevel + '|' + teamKey;
  const cached = cache.get(key);
  if (cached) return cached;
  const result = calculateWildThreatUncached(wild, wildLevel, team, save);
  // Bound memory for very long runs with many route/team combinations.
  if (cache.size >= 2500) cache.clear();
  cache.set(key, result);
  return result;
}

export function recommendBestChoice(results: WildThreatResult[], team: ThreatTeamMember[]) {
  const votes = new Map<number, number>();
  for (const result of results) {
    if (result.bestMemberId !== null) {
      votes.set(result.bestMemberId, (votes.get(result.bestMemberId) ?? 0) + 1);
    }
  }
  return [...team]
    .sort((a, b) => (votes.get(b.species.id) ?? 0) - (votes.get(a.species.id) ?? 0))[0] ?? null;
}

function unknownResult(speciesId: number): WildThreatResult {
  return {
    speciesId, rating: 'unknown', bestMemberId: null, bestMemberName: null,
    worstHitPercent: null, criticalHitPercent: null, turnsToKnockOut: null, score: null,
  };
}
