import {
  createBattleState,
  type TeamCheckBattleState,
  type TeamCheckPokemonState,
} from './team-check-battle-state';

export type TeamCheckTurnAction =
  | { kind: 'use-move'; pokemonId: string; moveId: string }
  | { kind: 'switch'; fromPokemonId: string; toPokemonId: string }
  | { kind: 'damage'; pokemonId: string; amount: number }
  | { kind: 'heal'; pokemonId: string; amount: number }
  | { kind: 'set-status'; pokemonId: string; status: string | null }
  | { kind: 'consume-item'; pokemonId: string };

function updateMember(
  state: TeamCheckBattleState,
  pokemonId: string,
  update: (member: TeamCheckPokemonState) => TeamCheckPokemonState,
): TeamCheckBattleState {
  const validated = createBattleState(state);
  let found = false;
  const pokemon = validated.pokemon.map((member) => {
    if (member.id !== pokemonId) return member;
    found = true;
    const next = update(member);
    if (next.hp < 0 || next.hp > next.maxHp || next.fainted !== (next.hp === 0)) {
      throw new Error('Action produced an invalid HP/fainted state');
    }
    return next;
  });
  if (!found) throw new Error('Action references an unknown Pokémon');
  return { ...validated, pokemon };
}

/** Spend one PP only when the selected move has PP available. */
export function spendMovePp(
  state: TeamCheckBattleState,
  pokemonId: string,
  moveId: string,
): TeamCheckBattleState {
  if (!moveId) throw new Error('Move identity is required');
  return updateMember(state, pokemonId, (member) => {
    if (member.fainted) throw new Error('A fainted Pokémon cannot act');
    const current = member.pp[moveId];
    if (!Number.isInteger(current) || current <= 0) throw new Error('Move has no PP remaining');
    return { ...member, pp: { ...member.pp, [moveId]: current - 1 } };
  });
}

/** Apply an externally calculated damage amount and mark zero-HP members fainted. */
export function applyBattleDamage(
  state: TeamCheckBattleState,
  pokemonId: string,
  amount: number,
): TeamCheckBattleState {
  if (!Number.isFinite(amount) || amount < 0) throw new RangeError('Damage must be a non-negative finite number');
  return updateMember(state, pokemonId, (member) => {
    if (member.fainted) return member;
    const hp = Math.max(0, member.hp - Math.floor(amount));
    return { ...member, hp, fainted: hp === 0 };
  });
}

/** Apply an externally calculated healing amount; fainted Pokémon cannot be revived. */
export function applyBattleHealing(
  state: TeamCheckBattleState,
  pokemonId: string,
  amount: number,
): TeamCheckBattleState {
  if (!Number.isFinite(amount) || amount < 0) throw new RangeError('Healing must be a non-negative finite number');
  return updateMember(state, pokemonId, (member) => {
    if (member.fainted) return member;
    return { ...member, hp: Math.min(member.maxHp, member.hp + Math.floor(amount)) };
  });
}

/** Set a status only on a living Pokémon; status immunity is decided by battle rules upstream. */
export function applyBattleStatus(
  state: TeamCheckBattleState,
  pokemonId: string,
  status: string | null,
): TeamCheckBattleState {
  return updateMember(state, pokemonId, (member) => {
    if (member.fainted) return member;
    return { ...member, status };
  });
}

/** Switch only to a living roster member; switch legality is checked by the battle runner. */
export function switchActivePokemon(
  state: TeamCheckBattleState,
  fromPokemonId: string,
  toPokemonId: string,
): TeamCheckBattleState {
  const validated = createBattleState(state);
  if (validated.activePokemonId !== fromPokemonId) {
    throw new Error('The outgoing Pokémon is not active');
  }
  if (fromPokemonId === toPokemonId) throw new Error('A Pokémon cannot switch to itself');
  const incoming = validated.pokemon.find((member) => member.id === toPokemonId);
  if (!incoming) throw new Error('Incoming Pokémon is not in the roster');
  if (incoming.fainted || incoming.hp <= 0) throw new Error('A fainted Pokémon cannot switch in');
  return { ...validated, activePokemonId: toPokemonId };
}

/** Apply consumption without replenishing the item during later battles. */
export function consumeBattleItem(
  state: TeamCheckBattleState,
  pokemonId: string,
): TeamCheckBattleState {
  return updateMember(state, pokemonId, (member) => ({ ...member, heldItem: null }));
}

/** A compact action dispatcher for the simulator after it resolves mechanics. */
export function applyResolvedTurnAction(
  state: TeamCheckBattleState,
  action: TeamCheckTurnAction,
): TeamCheckBattleState {
  switch (action.kind) {
    case 'use-move':
      return spendMovePp(state, action.pokemonId, action.moveId);
    case 'damage':
      return applyBattleDamage(state, action.pokemonId, action.amount);
    case 'heal':
      return applyBattleHealing(state, action.pokemonId, action.amount);
    case 'set-status':
      return applyBattleStatus(state, action.pokemonId, action.status);
    case 'switch':
      return switchActivePokemon(state, action.fromPokemonId, action.toPokemonId);
    case 'consume-item':
      return consumeBattleItem(state, action.pokemonId);
  }
}
