// @ts-nocheck
// Radical Red Showdown Gen 9 data mod, pinned to upstream commit
// 54955790eb71a0fb0a881850f1e8afed3bfe25bd (2026-08-31).
import { Dex } from '@pkmn/sim';
import { Abilities } from './abilities';
import { Conditions } from './conditions';
import { Items } from './items';
import { Moves } from './moves';
import { Pokedex } from './pokedex';
import { Rulesets } from './rulesets';
import { Scripts } from './scripts';

export const RR_SHOWDOWN_UPSTREAM_COMMIT = '54955790eb71a0fb0a881850f1e8afed3bfe25bd';
export const rrDex = (Dex as any).mod('gen9rr', {
  Abilities,
  Conditions,
  Items,
  Moves,
  Pokedex,
  Rulesets,
  Scripts,
});
