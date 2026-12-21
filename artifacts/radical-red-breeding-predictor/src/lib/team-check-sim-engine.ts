import { BattleStreams, RandomPlayerAI } from '@pkmn/sim';
import { rrDex, RR_SHOWDOWN_UPSTREAM_COMMIT } from '@/vendor/rrshowdown/gen9rr';

export type RadicalRedOpponentPokemonInput = {
  species: string;
  level?: number;
  levelRule?: string;
  nature: string;
  ability: string;
  item: string | null;
  moves: string[];
};

export type RadicalRedShowdownPokemonSet = {
  species: string;
  level: number;
  nature: string;
  ability: string;
  item: string;
  moves: string[];
  ivs: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  evs: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
};

const PERFECT_IVS = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
const ZERO_EVS = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };

/** Resolve printed cap-relative trainer levels without silently guessing. */
export function resolveRadicalRedOpponentLevel(
  levelRule: string | undefined,
  trainerLevelCap: number,
  explicitLevel?: number,
): number {
  if (Number.isInteger(explicitLevel) && explicitLevel! >= 1 && explicitLevel! <= 100) return explicitLevel!;
  if (!Number.isInteger(trainerLevelCap) || trainerLevelCap < 1 || trainerLevelCap > 100) {
    throw new RangeError('A valid trainer level cap is required');
  }
  const rule = (levelRule ?? '').trim();
  const relative = rule.match(/highest\s*lv(?:\s*([+-])\s*(\d+))?/i);
  if (relative) {
    const offset = relative[2] ? Number(relative[2]) * (relative[1] === '-' ? -1 : 1) : 0;
    const level = trainerLevelCap + offset;
    if (!Number.isInteger(level) || level < 1 || level > 100) {
      throw new RangeError('Resolved trainer level is outside the supported range');
    }
    return level;
  }
  const exact = rule.match(/^(?:lv\.?\s*)?(\d+)$/i);
  if (exact) {
    const level = Number(exact[1]);
    if (level >= 1 && level <= 100) return level;
  }
  throw new Error('Unsupported or missing trainer level rule: ' + (rule || 'N/A'));
}

/**
 * Convert one verified Hardcore trainer entry into a Showdown set.
 * Hardcore trainer documentation uses perfect IVs and no EVs; Ghost Marowak
 * is the documented exception with 252 HP EVs. Player EVs remain explicit.
 */
export function toRadicalRedOpponentSet(
  input: RadicalRedOpponentPokemonInput,
  trainerLevelCap: number,
  trainerIndexId?: string,
): RadicalRedShowdownPokemonSet {
  const species = rrDex.species.get(input.species);
  if (!species?.exists) throw new Error('Radical Red species data is unavailable: ' + input.species);

  const level = resolveRadicalRedOpponentLevel(input.levelRule, trainerLevelCap, input.level);
  const nature = rrDex.natures.get(input.nature);
  if (!nature?.name) throw new Error('Radical Red nature data is unavailable: ' + input.nature);

  const abilityParts = input.ability.split(/[;/]/).map((part) => part.replace(/\s*\([^)]*\)/g, '').trim()).filter(Boolean);
  const isFinalForm = /-(?:mega(?:-[xy])?|ultra)$/i.test(species.name);
  const abilityName = isFinalForm ? (abilityParts.at(-1) ?? '') : (abilityParts[0] ?? '');
  const ability = rrDex.abilities.get(abilityName);
  if (!abilityName || !ability?.exists) throw new Error('Radical Red ability data is unavailable: ' + input.ability);

  const rawItem = input.item?.trim() ?? '';
  const itemName = !rawItem || /^(?:none|no item)$/i.test(rawItem) ? '' : rawItem;
  const item = itemName ? rrDex.items.get(itemName) : null;
  if (itemName && !item?.exists) throw new Error('Radical Red item data is unavailable: ' + itemName);

  if (!Array.isArray(input.moves) || input.moves.length < 1 || input.moves.length > 4) {
    throw new Error('Trainer Pokémon must have one to four documented moves');
  }
  const moves = input.moves.map((rawMove) => {
    const candidate = rawMove.replace(/^HP\s+/i, 'Hidden Power ').replace(/^Pow-Up Punch$/i, 'Power-Up Punch');
    const move = rrDex.moves.get(candidate);
    if (!move?.exists) throw new Error('Radical Red move data is unavailable: ' + rawMove);
    return move.name;
  });

  const evs = { ...ZERO_EVS };
  if (trainerIndexId === 'rr41-041' && /marowak/i.test(species.name)) evs.hp = 252;

  return {
    species: species.name,
    level,
    nature: nature.name,
    ability: ability.name,
    item: item?.name ?? '',
    moves,
    ivs: { ...PERFECT_IVS },
    evs,
  };
}

export type RrBattleFormat = Record<string, unknown> & {
  id: string;
  name: string;
  mod: 'gen9rr';
  gameType: 'singles' | 'doubles';
};

/**
 * Build a Radical Red 4.1 battle format from the Radical Red Showdown
 * custom-game format while forcing the pinned RR mod for all mechanics.
 */
export function getRadicalRedBattleFormat(gameType: 'singles' | 'doubles' = 'singles'): RrBattleFormat {
  const base = rrDex.formats.get('gen9customgame');
  if (!base || !base.id) throw new Error('The base custom-game format is unavailable');
  return {
    ...base,
    id: gameType === 'doubles' ? 'rr41doubles' : 'rr41singles',
    name: gameType === 'doubles' ? 'Radical Red 4.1 Doubles' : 'Radical Red 4.1 Singles',
    mod: 'gen9rr',
    gameType,
  } as RrBattleFormat;
}

/**
 * Create the real Showdown battle engine with Radical Red's custom Gen 9
 * species, moves, abilities, items, battle scripts and conditions.
 *
 * This is the mechanics engine only. Opponent decision logic and campaign
 * search are deliberately separate; do not report a campaign result until
 * those layers are connected and validated.
 */
export type RadicalRedBattleOutcome = {
  winner: string | null;
  turns: number;
  score: number[];
  p1: string;
  p2: string;
};

/**
 * Run a complete battle through the Radical Red mechanics engine.
 * Decision policies are intentionally injected: the stock Showdown random
 * player is only a smoke-test baseline, not a model of Radical Red's trainer AI.
 */
export async function simulateRadicalRedBattle(
  playerTeam: RadicalRedShowdownPokemonSet[],
  opponentTeam: RadicalRedShowdownPokemonSet[],
  options: {
    gameType?: 'singles' | 'doubles';
    seed?: string | number[];
  } = {},
): Promise<RadicalRedBattleOutcome> {
  if (!playerTeam.length || !opponentTeam.length) throw new Error('Both battle teams must contain at least one Pokémon');
  const { stream, format } = createRadicalRedBattleStream(options.gameType ?? 'singles', false);
  const players = BattleStreams.getPlayerStreams(stream);
  const playerAi = new RandomPlayerAI(players.p1, { move: 1, mega: 1, seed: options.seed ?? null });
  const opponentAi = new RandomPlayerAI(players.p2, { move: 1, mega: 1, seed: options.seed ?? null });
  const playerTask = playerAi.start();
  const opponentTask = opponentAi.start();
  const resultTask = (async () => {
    for await (const chunk of stream) {
      if (chunk.startsWith('end\\n')) {
        return JSON.parse(chunk.slice(4)) as RadicalRedBattleOutcome;
      }
    }
    throw new Error('Radical Red battle stream ended without a result');
  })();

  await stream.write(`>start ${JSON.stringify({ format, seed: options.seed })}`);
  await stream.write(`>player p1 ${JSON.stringify({ name: 'Team Check Player', team: playerTeam })}`);
  await stream.write(`>player p2 ${JSON.stringify({ name: 'Team Check Opponent', team: opponentTeam })}`);

  const result = await resultTask;
  await Promise.all([playerTask, opponentTask]);
  return result;
}

export function createRadicalRedBattleStream(gameType: 'singles' | 'doubles' = 'singles', keepAlive = true): {
  stream: InstanceType<typeof BattleStreams.BattleStream>;
  format: RrBattleFormat;
  upstreamCommit: string;
} {
  const format = getRadicalRedBattleFormat(gameType);
  const stream = new BattleStreams.BattleStream({ keepAlive }, rrDex as any);
  return { stream, format, upstreamCommit: RR_SHOWDOWN_UPSTREAM_COMMIT };
}
