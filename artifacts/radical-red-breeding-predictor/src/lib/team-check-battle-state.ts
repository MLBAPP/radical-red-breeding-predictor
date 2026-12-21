/**
 * Persistent battle-state primitives for Team Check.
 *
 * This module models state that must survive consecutive battles. It does not
 * choose moves or predict AI actions; those belong to the battle search layer.
 * Recovery is explicit so B2B transitions cannot accidentally heal.
 */
export type TeamCheckPokemonState = {
  id: string;
  hp: number;
  maxHp: number;
  status: string | null;
  /** Sleep/toxic counters and other persistent major-status state from the battle engine. */
  statusState?: Record<string, unknown>;
  fainted: boolean;
  pp: Record<string, number>;
  maxPp: Record<string, number>;
  heldItem: string | null;
};

export type TeamCheckBattleState = {
  pokemon: TeamCheckPokemonState[];
  activePokemonId: string | null;
  usedVials: number;
};

export type BattleRecovery = {
  restoreHp: boolean;
  restorePp: boolean;
  clearStatus: boolean;
};

function validateMember(member: TeamCheckPokemonState): void {
  if (!member.id || !Number.isFinite(member.maxHp) || member.maxHp <= 0 ||
      !Number.isFinite(member.hp) || member.hp < 0 || member.hp > member.maxHp) {
    throw new RangeError('Invalid Pokémon identity or HP state');
  }
  if (member.fainted !== (member.hp === 0)) {
    throw new Error('Fainted state must agree with zero HP');
  }
  for (const [move, pp] of Object.entries(member.pp)) {
    const maximum = member.maxPp[move];
    if (!move || !Number.isInteger(pp) || pp < 0 ||
        !Number.isInteger(maximum) || maximum < pp) {
      throw new RangeError('Remaining PP must be valid and no greater than the move PP maximum');
    }
  }
  for (const move of Object.keys(member.maxPp)) {
    if (!(move in member.pp)) throw new Error('Every PP maximum must have a matching current PP value');
  }
}

function restoreAllPp(member: TeamCheckPokemonState): Record<string, number> {
  return { ...member.maxPp };
}

/** Clone and validate an initial state before simulation begins. */
export function createBattleState(state: TeamCheckBattleState): TeamCheckBattleState {
  const ids = new Set<string>();
  const pokemon = state.pokemon.map((member) => {
    validateMember(member);
    if (ids.has(member.id)) throw new Error('Duplicate Pokémon id in battle state');
    ids.add(member.id);
    return { ...member, pp: { ...member.pp }, maxPp: { ...member.maxPp }, statusState: member.statusState ? { ...member.statusState } : undefined };
  });
  if (!Number.isInteger(state.usedVials) || state.usedVials < 0 || state.usedVials > 6) {
    throw new RangeError('usedVials must be an integer from 0 through 6');
  }
  if (state.activePokemonId !== null && !ids.has(state.activePokemonId)) {
    throw new Error('Active Pokémon must belong to the battle state');
  }
  return { pokemon, activePokemonId: state.activePokemonId, usedVials: state.usedVials };
}

/** Apply the actual end-of-battle party state returned by the battle engine. */
export function applyBattlePartyState(
  state: TeamCheckBattleState,
  party: Array<{
    id: string;
    hp: number;
    maxHp: number;
    status: string | null;
    statusState?: Record<string, unknown>;
    fainted: boolean;
    heldItem: string | null;
    moves: Array<{ id: string; pp: number; maxPp: number }>;
  }>,
): TeamCheckBattleState {
  const validated = createBattleState(state);
  const byId = new Map(party.map((member) => [member.id, member]));
  const pokemon = validated.pokemon.map((member) => {
    const result = byId.get(member.id);
    if (!result) return member;
    const maxHp = Number.isFinite(result.maxHp) && result.maxHp > 0 ? result.maxHp : member.maxHp;
    const hp = result.fainted ? 0 : Math.max(0, Math.min(result.hp, maxHp));
    const pp = result.moves.length
      ? Object.fromEntries(result.moves.map((move) => [move.id, move.pp]))
      : { ...member.pp };
    const maxPp = result.moves.length
      ? Object.fromEntries(result.moves.map((move) => [move.id, move.maxPp]))
      : { ...member.maxPp };
    return {
      ...member,
      hp,
      maxHp,
      status: result.status,
      statusState: result.statusState ? { ...result.statusState } : undefined,
      fainted: hp === 0,
      heldItem: result.heldItem,
      pp,
      maxPp,
    };
  });
  return createBattleState({ ...validated, pokemon, activePokemonId: null });
}

/** A B2B transition carries HP, PP, status, fainting and item state unchanged. */
export function transitionToBackToBackBattle(result: TeamCheckBattleState): TeamCheckBattleState {
  return createBattleState(result);
}

/** Apply only recovery explicitly permitted at an ordinary checkpoint. */
export function recoverBattleState(
  state: TeamCheckBattleState,
  recovery: BattleRecovery,
): TeamCheckBattleState {
  const validated = createBattleState(state);
  const pokemon = validated.pokemon.map((member) => {
    // A fainted member is never revived by between-battle recovery.
    const hp = recovery.restoreHp && !member.fainted ? member.maxHp : member.hp;
    return {
      ...member,
      hp,
      pp: recovery.restorePp ? restoreAllPp(member) : { ...member.pp },
      status: recovery.clearStatus ? null : member.status,
      statusState: recovery.clearStatus ? undefined : member.statusState ? { ...member.statusState } : undefined,
      fainted: hp === 0,
    };
  });
  return { ...validated, pokemon, activePokemonId: null };
}

/** Use one Poké Vial outside battle: restore living members, never revive. */
export function usePokeVial(state: TeamCheckBattleState): TeamCheckBattleState {
  const validated = createBattleState(state);
  if (validated.usedVials >= 6) throw new Error('No Poké Vials remain');
  return {
    ...validated,
    usedVials: validated.usedVials + 1,
    activePokemonId: null,
    pokemon: validated.pokemon.map((member) => member.fainted ? member : ({
      ...member,
      hp: member.maxHp,
      status: null,
      statusState: undefined,
      pp: restoreAllPp(member),
    })),
  };
}

/** A Pokémon Center restores the six-vial supply; it does not revive Pokémon. */
export function refillPokeVialsAtPokemonCenter(state: TeamCheckBattleState): TeamCheckBattleState {
  return { ...createBattleState(state), usedVials: 0 };
}

/** Re-equip the configured loadout before an ordinary non-B2B battle. */
export function restoreHeldItemsForOrdinaryBattle(
  state: TeamCheckBattleState,
  heldItemsByPokemon: Record<string, string | null>,
): TeamCheckBattleState {
  const validated = createBattleState(state);
  const pokemon = validated.pokemon.map((member) =>
    Object.prototype.hasOwnProperty.call(heldItemsByPokemon, member.id)
      ? { ...member, heldItem: heldItemsByPokemon[member.id] }
      : member,
  );
  return createBattleState({ ...validated, pokemon, activePokemonId: null });
}

/** Consumed berries and other one-use items remain absent in the next fight. */
export function consumeHeldItem(
  state: TeamCheckBattleState,
  pokemonId: string,
): TeamCheckBattleState {
  const validated = createBattleState(state);
  let found = false;
  const pokemon = validated.pokemon.map((member) => {
    if (member.id !== pokemonId) return member;
    found = true;
    return { ...member, heldItem: null };
  });
  if (!found) throw new Error('Cannot consume an item for an unknown Pokémon');
  return { ...validated, pokemon };
}
