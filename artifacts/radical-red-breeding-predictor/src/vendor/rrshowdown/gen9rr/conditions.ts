// @ts-nocheck
// Radical Red Showdown gen9rr mod data, pinned upstream commit 54955790eb71a0fb0a881850f1e8afed3bfe25bd.
export const Conditions: {[k: string]: ModdedConditionData} = {
	frz: {
		name: 'frz',
		effectType: 'Status',
		onStart(target, source, sourceEffect) {
			if (sourceEffect && sourceEffect.effectType === 'Ability') {
				this.add('-status', target, 'frz', '[from] ability: ' + sourceEffect.name, '[of] ' + source);
			} else {
				this.add('-status', target, 'frz');
			}
			if (target.species.name === 'Shaymin-Sky' && target.baseSpecies.baseSpecies === 'Shaymin') {
				target.formeChange('Shaymin', this.effect, true);
			}
		},
		onResidualOrder: 10,
		onResidual(pokemon) {
			let dmgmod = 16;
			if (pokemon.hasAbility("thickfat")) dmgmod = 32;
			this.damage(pokemon.baseMaxhp / dmgmod);
		},
		onModifyMove(move, pokemon) {
			if (move.flags['defrost']) {
				this.add('-curestatus', pokemon, 'frz', '[from] move: ' + move);
				pokemon.setStatus('');
			}
		},
		onAfterMoveSecondary(target, source, move) {
			if (move.thawsTarget) {
				target.cureStatus();
			}
		},
		onDamagingHit(damage, target, source, move) {
			if (move.type === 'Fire' && move.category !== 'Status') {
				target.cureStatus();
			}
		},
	},
	hail: {
		inherit: true,
		onModifyDefPriority: 10,
		onModifyDef(def, pokemon) {
			if (pokemon.hasType('Ice') && this.field.isWeather('hail')) {
				return this.modify(def, 1.5);
			}
		},
		onWeather(target) {},
	},
	mustrecharge: {
		inherit: true,
		onStart() {},
	},
	gem: {
		inherit: true,
		onBasePower(basePower, user, target, move) {
			this.debug('Gem Boost');
			return this.chainModify(1.5);
		},
	},
	radicalredpermanentswamp: {
		name: 'Radical Red Permanent Swamp',
		effectType: 'PseudoWeather',
		duration: 0,
		onModifySpe(speed, pokemon) {
			if (pokemon.side.id === 'p1') return this.modify(speed, 0.25);
		},
	},
	radicalredpermanentmagmastorm: {
		name: 'Radical Red Permanent Magma Storm',
		effectType: 'PseudoWeather',
		duration: 0,
		onFoeTrapPokemon(pokemon) {
			if (pokemon.side.id === 'p1' && !pokemon.hasType('Fire')) pokemon.tryTrap();
		},
		onResidualOrder: 13,
		onResidual(pokemon) {
			if (pokemon.side.id === 'p1' && !pokemon.hasType('Fire')) {
				this.damage(pokemon.baseMaxhp / 8);
			}
		},
	},
	radicalredserenegrace: {
		name: 'Radical Red Serene Grace Field Effect',
		effectType: 'PseudoWeather',
		duration: 0,
		onModifyMovePriority: -2,
		onModifyMove(move, pokemon) {
			if (pokemon.side.id !== 'p2') return;
			if (move.secondaries) {
				for (const secondary of move.secondaries) {
					if (secondary.chance) secondary.chance *= 2;
				}
			}
			if (move.self?.chance) move.self.chance *= 2;
		},
	},
	radicalredomniboosted: {
		name: 'Radical Red Omni-Boosted',
		effectType: 'PseudoWeather',
		duration: 0,
		onSwitchIn(pokemon) {
			if (pokemon.side.id === 'p2') {
				pokemon.boostBy({ atk: 1, def: 1, spa: 1, spd: 1, spe: 1 });
			}
		},
	},
	radicalredstatlock: {
		name: 'Radical Red Boss Stat Lock',
		effectType: 'PseudoWeather',
		duration: 0,
		onTryBoost(boost, target) {
			if (target.side.id !== 'p2') return;
			for (const stat in boost) {
				if (boost[stat as keyof typeof boost]! < 0) delete boost[stat as keyof typeof boost];
			}
		},
	},
	radicalredmagnetrise: {
		name: 'Radical Red Permanent Magnet Rise',
		effectType: 'PseudoWeather',
		duration: 0,
		onSwitchIn(pokemon) {
			if (pokemon.side.id !== 'p2') return;
			if (pokemon.addVolatile('magnetrise', pokemon)) {
				const state = pokemon.volatiles.magnetrise;
				if (state) state.duration = 0;
			}
		},
	},
	radicalredbrockresistance: {
		name: 'Radical Red Brock Super-Effective Damage Reduction',
		effectType: 'PseudoWeather',
		duration: 0,
		onSourceModifyDamage(damage, source, target, move) {
			if (source.side.id === 'p1' && target.side.id === 'p2' && target.runEffectiveness(move) > 0) {
				return this.chainModify(2 / 3);
			}
		},
	},
	radicalredchuckendure: {
		name: 'Radical Red Chuck Automatic Endure',
		effectType: 'PseudoWeather',
		duration: 0,
		onDamage(damage, target, source, effect) {
			if (target.side.id === 'p2' && target.hp > target.maxhp * 0.75 &&
				damage >= target.hp && effect?.effectType === 'Move') {
				return target.hp - 1;
			}
		},
	},
	radicalrednoomniboostplayer: {
		name: 'Radical Red Player Omni-Boost Restriction',
		effectType: 'PseudoWeather',
		duration: 0,
		onModifyMove(move, pokemon) {
			if (pokemon.side.id !== 'p1' || !move.secondaries) return;
			move.secondaries = move.secondaries.filter((secondary) => {
				const boosts = secondary.self?.boosts;
				return !(boosts && ['atk', 'def', 'spa', 'spd', 'spe'].every((stat) => (boosts as any)[stat] > 0));
			});
		},
	},
	radicalredfireimmunity: {
		name: 'Radical Red Boss Fire Immunity',
		effectType: 'PseudoWeather',
		duration: 0,
		onTryHit(target, source, move) {
			if (target.side.id === 'p2' && move.type === 'Fire') return false;
		},
	},
	desolateland: {
		name: 'DesolateLand',
		effectType: 'Weather',
		duration: 0,
		onTryMovePriority: 1,
		onTryMove(attacker, defender, move) {
			if (move.type === 'Water' && move.category !== 'Status') {
				this.debug('Desolate Land water suppress');
				this.add('-fail', attacker, move, '[from] Desolate Land');
				this.attrLastMove('[still]');
				return null;
			}
		},
		onWeatherModifyDamage(damage, attacker, defender, move) {
			if (move.id === 'hydrosteam' && !attacker.hasItem('utilityumbrella')) {
				this.debug('Sunny Day Hydro Steam boost');
				return this.chainModify(1.5);
			}
			if (defender.hasItem('utilityumbrella')) return;
			if (move.type === 'Fire') {
				this.debug('Sunny Day fire boost');
				return this.chainModify(1.5);
			}
		},
		onFieldStart(field, source, effect) {
			this.add('-weather', 'DesolateLand', '[from] ability: ' + effect.name, '[of] ' + source);
		},
		onImmunity(type, pokemon) {
			if (pokemon.hasItem('utilityumbrella')) return;
			if (type === 'frz') return false;
		},
		onFieldResidualOrder: 1,
		onFieldResidual() {
			this.add('-weather', 'DesolateLand', '[upkeep]');
			this.eachEvent('Weather');
		},
		onFieldEnd() {
			this.add('-weather', 'none');
		},
	},
};
