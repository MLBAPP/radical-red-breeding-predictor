import { BattleStreams } from '@pkmn/sim';
import { rrDex, RR_SHOWDOWN_UPSTREAM_COMMIT } from '@/vendor/rrshowdown/gen9rr';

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
export function createRadicalRedBattleStream(gameType: 'singles' | 'doubles' = 'singles'): {
  stream: InstanceType<typeof BattleStreams.BattleStream>;
  format: RrBattleFormat;
  upstreamCommit: string;
} {
  const format = getRadicalRedBattleFormat(gameType);
  const stream = new BattleStreams.BattleStream({ keepAlive: true }, rrDex as any);
  return { stream, format, upstreamCommit: RR_SHOWDOWN_UPSTREAM_COMMIT };
}
