/**
 * Persistent battle-state primitives for Team Check.
 *
 * This module models state that must survive consecutive battles. It does not
 * choose moves or predict AI actions; those belong to the battle search layer.
 * Recovery is deliberately explicit so B2B transitions cannot accidentally heal.
 */
export type TeamCheckPokemonState = {
  id: string;
  hp: number;
  maxHp: number;
  status: string | null;
  fainted: boolean;
  pp: Record<string, number>;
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
  revive: boolean;
  restoreHeldItems: boolean;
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
    if (!move || !Number.isInteger(pp) || pp < 0) throw new RangeError('Invalid remaining PP');
  }
}

/** Clone and validate an initial state before simulation begins. */
export function createBattleState(state: TeamCheckBattleState): TeamCheckBattleState {
  const ids = new Set<string>();
  const pokemon = state.pokemon.map((member) => {
    validateMember(member);
    if (ids.has(member.id)) throw new Error('Duplicate Pokémon id in battle state');
    ids.add(member.id);
    return { ...member, pp: { ...member.pp } };
  });
  if (!Number.isInteger(state.usedVials) || state.usedVials < 0 || state.usedVials > 6) {
    throw new RangeError('usedVials must be an integer from 0 through 6');
  }
  if (state.activePokemonId !== null && !ids.has(state.activePokemonId)) {
    throw new Error('Active Pokémon must belong to the battle state');
  }
  return { pokemon, activePokemonId: state.activePokemonId, usedVials: state.usedVials };
}

/**
 * A B2B transition carries every battle condition forward. No recovery,
 * switching preparation, PP restoration or held-item replenishment occurs.
 */
export function transitionToBackToBackBattle(result: TeamCheckBattleState): TeamCheckBattleState {
  return createBattleState(result);
}

/** Apply only the recovery explicitly allowed at an ordinary checkpoint. */
export function recoverBattleState(
  state: TeamCheckBattleState,
  recovery: BattleRecovery,
): TeamCheckBattleState {
  const validated = createBattleState(state);
  const pokemon = validated.pokemon.map((member) => {
    const hp = recovery.revive && member.fainted
      ? member.maxHp
      : recovery.restoreHp && !member.fainted
        ? member.maxHp
        : member.hp;
    const pp = recovery.restorePp
      ? Object.fromEntries(Object.keys(member.pp).map((move) => [move, 99]))
      : { ...member.pp };
    return {
      ...member,
      hp,
      pp,
      status: recovery.clearStatus ? null : member.status,
      fainted: hp === 0,
      // Consumed items stay consumed unless an explicit pre-battle preparation
      // layer assigns a newly obtainable item. Recovery never recreates them.
      heldItem: member.heldItem,
    };
  });
  return { ...validated, pokemon, activePokemonId: null };
}

/** Use one Poké Vial outside battle: heal living members, never revive. */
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
      pp: Object.fromEntries(Object.keys(member.pp).map((move) => [move, 99])),
    })),
  };
}

/** A Pokémon Center restores the six-vial supply; it does not revive Pokémon. */
export function refillPokeVialsAtPokemonCenter(state: TeamCheckBattleState): TeamCheckBattleState {
  return { ...createBattleState(state), usedVials: 0 };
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
