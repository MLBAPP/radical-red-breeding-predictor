import type { SpeciesRecord } from '@/lib/breeding-engine';
import type { LoadedSave } from '@/contexts/save-context';
import { calculateRadicalRedDamage } from '@/lib/radical-red-damage';
import {
  getPotentialRandomizedAbilities,
  getRandomizedLevelUpMoves,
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
  statusThreat: number;
};

function abilitiesFor(species: SpeciesRecord, save: LoadedSave): string[] {
  return getPotentialRandomizedAbilities(species, save);
}

const STATUS_MOVE_THREAT: Readonly<Record<string, number>> = {
  // Speed control and paralysis can make otherwise safe switch-ins dangerous.
  'Thunder Wave': 28, Glare: 28, 'Stun Spore': 26, Nuzzle: 28,
  // Sleep and major status can remove turns or create escalating damage.
  Spore: 36, 'Sleep Powder': 34, Hypnosis: 30, Sing: 26, Yawn: 28,
  Toxic: 28, 'Will-O-Wisp': 25, 'Poison Powder': 22, 'Thunder Cage': 24,
  // Confusion and disruption.
  'Confuse Ray': 16, Supersonic: 14, Swagger: 14, 'Sweet Kiss': 14,
  'Teeter Dance': 16, Disable: 12, Encore: 16, Taunt: 14,
  // Defensive support and recovery can extend the encounter.
  'Light Screen': 12, Reflect: 12, 'Aurora Veil': 16,
  Wish: 8, Recover: 10, Roost: 9, Synthesis: 9, 'Soft-Boiled': 10,
  'Slack Off': 10, 'Moonlight': 9, 'Morning Sun': 9,
};

function statusMoveThreatScore(move: string): number {
  return STATUS_MOVE_THREAT[move] ?? 0;
}

/** Ability effects that remain relevant even when the randomized moves are status-only. */
function abilityPressureScore(
  wildAbilities: string[],
  teamAbilities: string[],
  hasStatusMoves: boolean,
): number {
  let score = 0;
  for (const ability of wildAbilities) {
    if (['Static', 'Flame Body', 'Poison Point', 'Effect Spore'].includes(ability)) score = Math.max(score, 14);
    else if (['Rough Skin', 'Iron Barbs'].includes(ability)) score = Math.max(score, 12);
    else if (ability === 'Intimidate') score = Math.max(score, 10);
    else if (ability === 'Prankster' && hasStatusMoves) score = Math.max(score, 12);
  }
  const counters = new Set(teamAbilities);
  if (counters.has('Limber') || counters.has('Immunity') || counters.has('Water Veil')) score = Math.max(0, score - 8);
  return score;
}

/** Evaluates a randomized wild species against only the team supplied by the caller. */
function calculateWildThreatUncached(
  wild: SpeciesRecord,
  wildLevel: number,
  team: ThreatTeamMember[],
  save: LoadedSave,
): WildThreatResult {
  if (!team.length) return unknownResult(wild.id);
  const wildMoves = getRandomizedLevelUpMoves(wild, wildLevel, save);
  const wildAbilities = abilitiesFor(wild, save);
  if (!wildMoves.length || !wildAbilities.length) return unknownResult(wild.id);
  const wildAttacks = wildMoves.filter((move) => {
    const data = getRadicalRedMoveData(move);
    return Boolean(data && data.power > 0 && data.category !== 'Status');
  });
  const wildStatusThreat = Math.max(0, ...wildMoves.map(statusMoveThreatScore));

  const scored: MemberScore[] = [];
  for (const member of team) {
    const teamMoves = getRandomizedLevelUpMoves(member.species, member.level, save);
    const teamAbilities = abilitiesFor(member.species, save);
    if (!teamMoves.length || !teamAbilities.length) continue;
    const teamAttacks = teamMoves.filter((move) => {
      const data = getRadicalRedMoveData(move);
      return Boolean(data && data.power > 0 && data.category !== 'Status');
    });
    const teamStatusMoves = teamMoves.filter((move) => {
      const data = getRadicalRedMoveData(move);
      return !data || data.power <= 0 || data.category === 'Status';
    });

    let bestAbilityScore: MemberScore | null = null;
    for (const teamAbility of teamAbilities) {
      let incoming = 0;
      let critical = 0;
      let incomingSpeedLoss = false;
      const statusThreat = Math.max(
        wildStatusThreat,
        abilityPressureScore(wildAbilities, teamAbilities, wildMoves.length > wildAttacks.length),
      );
      for (const wildAbility of wildAbilities) {
        for (const move of wildAttacks) {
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
        for (const move of teamAttacks) {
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
      // A status-only opponent is not harmless, but lack of a damaging move
      // must not be mistaken for an automatic red threat either.
      const teamStatusValue = Math.max(0, ...teamStatusMoves.map(statusMoveThreatScore));
      const effectiveStatusThreat = Math.max(0, statusThreat - Math.min(10, teamStatusValue * 0.25));
      const score = incoming + effectiveStatusThreat
        + (outgoing > 0 ? Math.max(0, turns - 1) * 18 : 0)
        + (incomingSpeedLoss && incoming >= 35 ? 12 : 0);
      const candidate: MemberScore = {
        member, incoming, critical, outgoing, turns,
        speedDisadvantage: incomingSpeedLoss, score,
        statusThreat: effectiveStatusThreat,
      };
      if (!bestAbilityScore || candidate.score < bestAbilityScore.score) bestAbilityScore = candidate;
    }
    if (bestAbilityScore) scored.push(bestAbilityScore);
  }

  if (!scored.length) return unknownResult(wild.id);
  scored.sort((a, b) => a.score - b.score);
  const best = scored[0];
  const rating: WildThreatResult['rating'] =
    best.incoming >= 100 || best.incoming > 50 || best.incoming + best.statusThreat >= 65
      ? 'red'
      : best.turns >= 2 && best.outgoing > 0
          || best.critical >= 50
          || best.statusThreat >= 25
          || (best.speedDisadvantage && best.incoming >= 35)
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
