# Radical Red 4.1 Trainer AI Calibration

Status: research specification; not a claim of byte-for-byte emulation.

This document separates the public reverse-engineering beta's evidence from the current Team Check implementation. The calibration model must improve prediction of the game's decisions, not select a single strongest team. Calibration experiments may use the full randomized encounter pool available before Brendan; normal Nuzlocke campaign simulations must continue to use only Pokémon actually captured in that run.

## Reference and confidence limits

Primary reference: https://github.com/senorale/radical-red-battle-ai

Partner Brendan IV provenance: the Radical Red 4.1 Hardcore trainer dump lists Trainer Brendan (ID 0x37) with the same level-55 Masquerain / Exploud / Sceptile lineup, moves, natures and items. Its IV spreads are used for both Brendan tag-battle partner records: Masquerain and Exploud 31 across all stats; Sceptile 31 HP / 30 Atk / 31 Def / 30 SpA / 31 SpD / 30 Spe. The dump lists base Sceptile's Overgrow, but the user's randomized in-game partner data shows Unburden before Mega Evolution and Technician after Mega Evolution; the encoded ability preserves both as `Unburden; Technician (Mega)`. Source: https://gist.github.com/Rudo2204/ed23cfda024998b566128318963ea7a5

Partner Lance provenance: the partner-specific Cerulean Cave listing confirms Dragapult / Dialga / Mega Salamence at levels 83 / 83 / 82, including Dialga's partner ability Telepathy. The Hardcore trainer dump's Champion Lance entry confirms the matching all-31 IV spreads and corresponding moves, natures and items; the partner-specific Telepathy ability is retained rather than substituting Champion Lance's Pressure ability. Sources: https://nuzlockeatlas.com/radical-red/boss-teams/ and https://gist.github.com/Rudo2204/ed23cfda024998b566128318963ea7a5

The reference is explicitly beta. Its README and findings document say that the in-game evidence came from one playthrough only through the second gym, with a few dozen trainer battles, a handful of doubles battles, and repeat tests from a few savestates. Most rules are code-derived hypotheses. It explicitly says later bosses, most abilities/items, weather, terrain, Hardcore Mode, and most doubles battles had not been tested in-game.

Use its labels consistently:
- VERIFIED: model predictions matched logged game decisions in the tested cases.
- TESTED: code hypothesis supported by live viewer/repeat-test output.
- OBSERVED: repeated game behavior not yet explained by code.
- HYPOTHESIS: decompiled-code interpretation without adequate live validation.

No beta finding should be promoted to production truth solely because it is in decompiled code. Keep source-derived hypotheses distinguishable from observed/verified behavior.

## High-confidence findings to preserve

1. The enemy selects its action before the player chooses that turn's action. It predicts the player's move from the player's move set; it does not wait to observe the actual selection. Hardcore may re-pick after a player switch under its anti-switch rule.
2. On 25% of eligible turns, voluntary switch checks are skipped entirely.
3. Trainer AI does not use trainer bag items, according to the decompile.
4. Active-Pokémon KO estimates use floor(max-damage-roll × 93 / 100), not simply the ninth of sixteen damage rolls.
5. Switch-in scoring has an observed bench-damage-cache bug: the incoming Pokémon's own damage/KO potential is read as zero. In practice, switch-in choice is dominated by Speed and how well the candidate takes the player's attacks.
6. The switch-in score and the decision to switch are separate flows. Post-KO replacements do not run the voluntary switch checks.
7. Hardcore anti-switch re-pick is distinct from ordinary switching and must not be confused with a general "AI knows the switch" rule.
8. Doubles uses a separate role/damage/target system while both sides still have multiple usable Pokémon; 1-v-1 falls back to singles behavior.

## Current Team Check implementation: comparison

Relevant implementation:
- `src/lib/team-check-ai-policy.ts`
- `src/lib/team-check-ai-model.ts`
- `src/lib/team-check-simulation.ts`
- `src/lib/team-check-sim-engine.ts`

The current model already includes useful parts of the beta: the 93% active damage estimate; the 25% voluntary-switch skip; many ability/type/terrain status immunities; Hardcore re-pick counter thresholds; switch-in scoring shaped around the bench-damage bug; hazard-aware entry; speed/priority calculations; a doubles role ladder; and some partner coordination.

The following are the main calibration gaps, ordered by likely impact:

### P0 — decision prediction and turn ordering

- The beta says the AI scores the player's moveset and predicts the move it believes the player will choose. The current policy has a `predictPlayerAttack` helper for some switch checks, but its general `actsBefore` helper compares against the highest priority among all usable defender moves. That is not the same as comparing against the AI's predicted player move. It can therefore misjudge move order, KO-before-retaliation, Sucker Punch, and switch decisions when the player has priority options.
- Implemented on `cloudflare-workers-deploy`: `predictPlayerMove` considers usable damaging and status moves, predicts a switch when supported moves are scorable but none reaches 100, and distinguishes that from an unknown prediction when damage cannot be calculated. Trainer move-order / KO checks compare against the predicted move (or switch priority -6), not the opponent's highest theoretical priority move. The prediction is used in singles switch checks, speed-drop evaluation, and doubles partner coordination. Regression assertions cover status prediction, unknown-vs-switch, priority ordering, and switch priority.
- Remaining limitation: the prediction still uses the current simplified score rules and omits unsupported damaging move families until their dedicated Radical Red scoring is modeled. It is an improved prediction layer, not yet a full implementation of the ROM's move scorer.
- Preserve the game's decision-before-player-choice order. Do not let the trainer policy read the player's actual current-turn choice except in the documented Hardcore re-pick path.

### P0 — singles role-aware scoring

- The singles role classifier now models the documented priority order for Baton Pass (when another teammate is available), Haze/Clear Smog phazing, Wish/Heal Bell cleric, recognized trapping moves, Choice items/Gorilla Tactics/Assault Vest, screens, unfinished entry hazards (including Roar/Whirlwind phazing), and then attack-count/boost/status roles. Zero- or one-attack utility sets classify as stall. These checks use current usable moves and live side conditions where represented.
- The classifier remains an approximation: trapping is recognized by known move IDs and the canonical `partiallytrapped`/`trapped` volatile tags, but the ROM's full effect-ID mapping is not yet independently validated; dynamic effects such as all Baton Pass recipient and hazard/screen state variants also need further validation.
- Implemented on `cloudflare-workers-deploy`: role-specific slow-KO bonuses now cover pure attacker (+8), setup-status (+8), setup-stats (+6, or +8 when removing the last foe is advantageous), stall/phazing (+8, or +9 for the advantageous last-foe KO), Baton Pass (+3 or +8 depending on whether the foe can 2HKO, or +9 for the last-foe case), cleric (+6/+7, or +9 for last foe), screens (+6/+9, or +9 for last foe), and hazard setter (+3/+6, or +9 for last foe). The last-foe branch checks the target's strongest usable move against the trainer using the RRCalc damage estimate; unknown damage does not count as a threat.
- Implemented: generic status/volatile move viability now uses the CFRU `IncreaseStatusViability` role table, with effect weight 1 where a more specific move-effect handler has not yet been modeled. Pure attackers receive no generic status bonus; setup-stats gets +3 only when the target cannot 2HKO; setup-status and phazing get +5; stall and cleric +4; screens +3; hazards +3; Baton Pass gets no bonus at this low effect weight. This is intentionally not a substitute for move-specific sleep, burn, paralysis, poison, setup, recovery, and phazing conditions.
- Implemented: role-aware stat-boost scoring now follows the CFRU `IncreaseStatViability` role table. Pure/setup-stats sweepers receive +4 for a viable setup move; Baton Pass support receives +5 for offensive, +4 for defensive, or +6 for evasion boosts; other support roles use the status-viability table. Setup is rejected when boosts are already capped, Contrary reverses the move, the trainer is expected to faint from residual damage, Unaware or Haze/Clear Smog negates the benefit, or the opponent can KO first (including a slower trainer facing a 2HKO). These are conservative approximations of `ShouldTryToSetUpStat`, not a complete port.
- Implemented: sleep moves now use the separate CFRU `IncreaseSleepViability` table. Accurate sleep moves receive the role-specific direct bonus; low-accuracy sleep moves use the lower status-viability table. Doubles now use their own class-based status viability and accurate sleep bonuses, including the +17 utility value and spread-sleep bonuses (+18 setup, +16 Trick Room, +17 phazing, +19 team support) only when the adjacent partner is also susceptible. Yawn is rejected when the trainer can KO immediately. Sleep prevention covers Insomnia/Vital Spirit/Sweet Veil, grounded Electric/Misty Terrain, Safeguard, Substitute, and the supported status protections. Yawn now uses the predicted action: it does not waste a sleep turn when the foe stays in and can be KOed, but it can still be selected when the foe is predicted to switch or heal. The last-Pokemon guard now checks protection/healing moves, the foe's estimated KO/2HKO threat, turn order, and the Truant exception; full in-game party/switch edge cases still need validation.
- Implemented: slow-KO preference is only granted when the AI has a predicted opposing action and does not know Protect. It is suppressed when the player is predicted to switch or would faint from its own supported residual/contact damage after its predicted action; a predicted healing move and the AI's Moxie ability are explicit exceptions. The residual model now covers Perish Song, curse, nightmare, Leech Seed, poison/toxic, burn, sand/hail, partial trapping/Binding Band, Salt Cure, Sea of Fire, Bad Dreams, Solar Power, Dry Skin, Leftovers, Black Sludge, Poison Heal, Rain Dish, Ice Body, Aqua Ring, Ingrain, Grassy Terrain, Magic Guard, and selected weather immunities. Rocky Helmet/Rough Skin/Iron Barbs contact damage is modeled separately and included in the slow-KO gate.
- Implemented: recovery now follows the CFRU `ShouldRecover` turn-order and damage gates. It checks the actual heal amount, the 93%-estimated opponent damage, whether the trainer acts before the opponent, and whether healing prevents an immediate KO or 2HKO. Stall/phazing roles receive the stronger recovery bonus; other roles use the status-viability table. Tests cover full HP, healing before a lethal hit, healing between hits, and an incapacitated target.
- Implemented: Protect scoring now models the key `ShouldProtect` gates: don't protect if the trainer will faint from residual damage or the opponent is incapacitated; favor protection for useful Toxic/Flame Orb synergies, Moody/Speed Boost, residual damage on the opponent, a lethal/2HKO threat, Explosion, and selected semi-invulnerable states; discourage consecutive Protect. Last-mon Yawn protection is also represented. Doubles ally-protection coordination and some special boss/Dynamax cases remain unmodeled.
- Implemented: cleric Wish and Heal Bell/Aromatherapy now check actual party needs. Wish is favored when a living teammate is below 65% HP, but avoided if the last trainer Pokémon cannot survive the delay without protection or if the trainer can simply KO the last opposing Pokémon. Heal Bell excludes Soundproof party members as cure targets. Regression tests cover these conditions.
- Implemented: pivot moves (U-turn, Volt Switch, Flip Turn, Parting Shot, Teleport, Baton Pass, Shed Tail, and Chilly Reception) now consult the existing bench switch-in scorer. The policy considers the active Pokémon's re-entry hazard damage, replacement survival/resistance/speed, immediate KO threats, slower 2HKO threats, useful offensive boosts, and whether the pivot move is the only KO option. The role-specific pivot bonuses follow the CFRU table. Predicted-opponent-switch intent and some special pivot interactions are still approximated.
- Implemented: voluntary emergency switching now also consults the expanded residual-faint model before the older Curse/Nightmare/Toxic/Leech Seed rules. It can switch before lethal burn/poison, binding damage, Salt Cure, weather/ability chip, or similar supported residual sources finish the active Pokémon; Magic Guard and recovery effects are accounted for.
- Implemented: Sucker Punch is rejected when the predicted opponent action is a status move, a switch, a delayed-damage move, or a charge-turn move that will not hit this turn. Solar Beam/Solar Blade are allowed when sunlight removes the charge turn. First Impression now shares Fake Out's first-active-turn bonus and later-turn penalty.
- Implemented: Counter, Mirror Coat, and Metal Burst require a predicted damaging hit; Counter/Mirror Coat require the matching physical/special category, and Substitute or a predicted switch/status move invalidates the counter. Metal Burst is rejected if the trainer would move before the opponent.
- Implemented: Counter and Mirror Coat each receive the CFRU 50% -10 viability penalty; Metal Burst shares the predicted-hit/turn-order validation but does not inherit that penalty. The penalty roll is only consumed when the counter is otherwise valid.
- Implemented: trainer move scoring applies the source-backed opposing ability-trigger penalties: Justified -4 when the target can raise Attack and has a usable physical move; Rattled -9 (or -1 when the move can 2HKO) and Steam Engine -9 (or -5 when it can 2HKO) when the attacker is faster and the relevant stat can still rise.
- Implemented: damaging moves blocked by absorb abilities receive -20, Soundproof/Bulletproof/Overcoat blockers receive -10, Levitate receives -15 when Gravity/Thousand Arrows do not bypass it, and other no-effect/guaranteed-miss damaging moves receive -15 rather than being treated as impossible choices. Doubles damage scoring retains its separate -30 type-immunity / -40 ability-absorption values.
- Implemented: high-chance flinch secondaries count as useful doubles damage effects only when the trainer acts before the target and Inner Focus/Substitute do not block the flinch. Frozen trainers receive +10 for a thawing Fire attack in singles or +20 in doubles.
- Implemented: Destiny Bond checks whether the foe's strongest usable move can KO (when the trainer moves first) or 2HKO (when the trainer moves second), and avoids repeating an already-active Destiny Bond. This follows the CFRU's strongest-move threat check even when the predicted action itself is a status move or switch; that quirk is preserved rather than silently "corrected."
- Implemented: Knock Off receives the CFRU item-removal viability bonus only when the target holds a removable, beneficial item and the trainer is not preserving it for Poltergeist. Already-harmful items and unremovable items do not receive the bonus; Poltergeist is rejected if the target holds no item.
- Implemented: Trick/Switcheroo now score the held-item transfer using the CFRU item-quality cases: Choice Scarf, mismatched Choice Band/Specs, Toxic/Flame Orb when the target is susceptible and the trainer does not benefit, Black Sludge, Lagging Tail, Sticky Barb, Iron Ball, Utility Umbrella, and Assault Vest. Mental/field immunities and targets that benefit from poison/burn are accounted for. Regression tests cover the item cases.
- Implemented: Rain Dance, Sunny Day, Sandstorm, and Hail/Snowscape now receive weather-synergy scoring based on the CFRU positives: the user's ability, types, move coverage, held weather rock, the opponent's weather-sensitive moves, and whether the same weather is already active. Aurora Veil screeners receive the stronger hail value; doubles setup attackers and team-support roles use their doubles-specific viability values. Weather that benefits neither side is discouraged.
- Implemented: Trick Room now checks the active battlers' average Speed before setting or preserving the field; doubles Trick Room setter/attacker roles receive the CFRU +19 setup value when the trainer side is slower, and the slower side avoids resetting an already-active Trick Room. Tailwind uses role-specific CFRU values, including +18 for doubles team support and slower setup attackers. Gravity checks accuracy-dependent move synergy and whether it would undo Gravity for a Levitate/Magnet Rise user; Wonder Room checks the target's physical/special move mix against the trainer's weaker defense; Magic Room uses the CFRU base status value. Regression tests cover these cases. Speed averaging includes stat stages, paralysis/Quick Feet, selected weather-speed abilities, and Tailwind; item/event modifiers remain a known approximation.
- Implemented: Magnet Rise and Ion Deluge now consult the predicted opposing action for their Ground/Normal-type interactions. Court Change is favored only when the represented side conditions show a net transfer away from the trainer's hazards and toward the trainer's screens/support effects. Screen move scoring now actually receives the predicted action from the trainer move scorer; previously the optimization that skipped most status-move predictions also skipped the prediction required by Reflect/Light Screen decisions.
- Implemented: Pain Split now checks the CFRU 20% HP-equalization threshold, the amount of healing it can provide, whether the opponent can KO/2HKO, and whether the trainer acts before the predicted opposing move. Its role bonus follows the singles stall and doubles role paths. Regression tests cover useful equalization, insufficient HP gain, and losing turn order.
- Implemented: Leech Seed has a dedicated viability handler. It rejects Grass types, an already-seeded target, Rapid Spin, Liquid Ooze, and Magic Guard; otherwise it uses the CFRU role-specific status bonus without stacking the generic status bonus.
- Implemented: Spite now checks the predicted opposing action. It receives its role-specific bonus when the predicted move is a status move, or when the trainer moves first and the predicted damaging move has four or fewer PP. It is not rewarded against a predicted switch or a move with more remaining PP.
- Implemented: Substitute now uses the CFRU `ShouldUseSubstitute` conditions: no existing Substitute, an incapacitated foe, a predicted switch, or sufficiently low incoming damage / enough HP remaining after the hit. Singles role bonuses and the separate doubles role ladder are represented; the trainer's predicted action is wired into the status-move scorer. Unsupported or uncalculable damaging predictions are conservatively rejected rather than treated as zero damage.
- Implemented: Belly Drum now requires more than half HP, a non-Contrary ability, Attack below +6, and a usable physical follow-up. It reuses the shared setup safety checks and applies the Belly Drum-specific role value; regression tests cover the HP cost, Contrary, capped Attack, and missing physical follow-up.
- Implemented: Stockpile now values its Swallow/Spit Up recovery synergy and otherwise uses its defensive stat-boost checks; Contrary blocks the standalone defensive setup. Charge favors its Electric-power interaction when an Electric attack is available and otherwise uses its Special Defense setup value. Both have targeted regression coverage.
- Implemented: Imprison now receives the stronger status-viability value when the foe's predicted move is also in the trainer's usable moveset, and the lower base value otherwise. It is wired to the same predicted-action path as the other prediction-sensitive status moves.
- Implemented: Laser Focus is only rewarded when the trainer cannot simply KO the foe immediately and can survive the opposing damage long enough to use its follow-up. The decision uses the same 93%-estimated KO/2HKO threat checks and predicted turn order; regression tests cover safe setup, a slower user facing a 2HKO, and an immediate KO opportunity.
- Implemented: Snatch now checks the predicted opponent move's Snatch flag before receiving its status bonus. Psych Up now requires a meaningful foe stat stage of at least +2 that the trainer has not already matched, and rejects Contrary; damage roles receive the stronger copied-stat value.
- Implemented: Reflect and Light Screen now check the opponent's physical/special move coverage and predicted action before choosing the screen. Aurora Veil requires hail/snow and is rejected when already active or both regular screens are up. Screen-support roles and doubles team-support roles receive their CFRU-specific stronger viability bonuses.
- Implemented: dedicated hazard-setter scoring now differentiates Sticky Web (+7), Stealth Rock (+6), Toxic Spikes (+5), and Spikes (+4), checks whether known opposing reserve Pokémon can be affected, avoids Toxic Spikes when a grounded, hazard-affected Poison type can absorb them, avoids wasting setup when all known foes have Heavy-Duty Boots, and suppresses hazard setup after a revealed Magic Coat. Unknown opposing-party data falls back to the previous conservative role-based score.
- Implemented: Taunt, Encore, Disable, and Torment now use the predicted opposing action and last-move state. Encore rewards locking a foe into a recent status/ineffective move; Disable favors disabling a move the foe is predicted to repeat or that threatens an immediate KO; Torment favors Choice-locked targets. Taunt checks for an actual status-move threat and is discouraged against Mental Herb, an already-Taunted target, or a Choice-locked foe with no status move. These moves use the role-specific status-viability table rather than a generic flat bonus.
- Implemented: Toxic now has its own role-aware viability handler. It rejects Poison/Steel targets unless the trainer has Corrosion, and rejects status-immunity or status-benefiting abilities, Magic Guard, Poison Heal, existing status, Substitute, Safeguard, and grounded Misty Terrain. Corrosion bypasses type immunity but not ability/field protections.
- Implemented: fixed-damage moves used by the KO/2HKO threat check now have explicit handlers for Seismic Toss, Night Shade, Dragon Rage, Sonic Boom, Final Gambit, and Guardian of Alola, including their fixed values and known type immunities. Seismic Toss's level-based damage and Ghost immunity are regression-tested.
- A battle-event recursion issue was found during CI: live Showdown `Pokemon.getStat()` dispatches battle events and can recursively request moves during AI choice construction. Speed/stat comparisons now use event-free stored stats and stat stages for live Pokémon, while detached test doubles may still use their supplied `getStat()`. This is a safety approximation: stat modifiers from weather, items, abilities, and other battle events are not yet fully represented in every comparison. Regression coverage must retain this distinction.
- These are source-derived beta implementations, not live-verified parity. Do not treat this as full role or move-effect parity.
- Move selection must model the beta's rule that the AI favors its strongest move when it cannot secure the relevant KO bonus; raw maximum damage is not itself the entire scoring algorithm.

### P1 — move-specific rules and prediction reactions

The earlier generic-status gap is now partially addressed with separate handlers for setup, recovery, sleep/Yawn, Taunt, Protect, Sucker Punch, First Impression, Counter/Mirror Coat/Metal Burst, Destiny Bond, Encore, Disable, Torment, pivots, Knock Off, Trick/Switcheroo, weather setters, and terrain setters. Roar/Whirlwind phazing now checks for useful raised stats, existing entry hazards, Dynamax protection (phazing still works through Substitute), imminent Perish Song, and whether the attacker can simply KO instead. Haze also values removing useful foe boosts, can reset the trainer's own harmful drops, and avoids erasing a doubles partner's boosts; Clear Smog receives a target-specific boost-removal bonus in the damaging-move scorer. These are source-derived approximations with targeted regression tests, not live-verified parity. Remaining move families still needing dedicated handlers or deeper validation include additional phazing edge cases and item/field interactions.

Particularly important tests:
- Taunt against a target with at least one usable status move.
- Sucker Punch when the predicted player action is an attack, status move, or switch.
- Protect on consecutive turns, including the Radical Red double-Protect behavior.
- Setup against faster/slower targets, one-hit and two-hit threats, Unaware, Haze/Clear Smog, Contrary, stat-stage caps, and Stored Power/Power Trip.
- Sleep and Yawn across accurate/low-accuracy moves, sleep-immunity abilities, terrain, Safeguard, Substitute, immediate-KO opportunities, and predicted switches.
- Recovery at full HP, high HP, and when healing changes a predicted KO/2HKO.
- Pivot scoring when a switch is strategically good/bad or the AI is about to be KO'd.
- Hazards when the player has 3 or fewer healthy Pokémon (the beta documents a possible re-use quirk); verify the existing hazard-setter role scoring and its live side-condition checks.

### P1 — damaging-move viability and secondary effects

Additional source-derived scoring corrections now have regression coverage:

- Counter, Mirror Coat and Metal Burst are treated as counterattacks rather than generic status moves. They require a predicted damaging hit; Counter requires physical, Mirror Coat special, and Metal Burst requires the trainer to move after the incoming hit. Counter and Mirror Coat receive the documented 50% −10 penalty; Metal Burst does not inherit that penalty.
- Known opposing ability interactions use source-backed viability penalties instead of being treated as impossible choices: type-absorbing abilities −20; Soundproof, Bulletproof and Overcoat −10; Levitate and ordinary type immunity / no-effect damaging moves −15. Mold Breaker, Teravolt and Turboblaze bypass the relevant ability blocks. Powder moves receive the documented −10 penalty against Grass types, Overcoat and Safety Goggles; priority-blocking abilities/terrain receive −10.
- Dark attacks that trigger Justified, Bug/Dark/Ghost attacks that trigger Rattled, and Fire/Water attacks that trigger Steam Engine receive conditional −4 to −9 penalties, reduced when the move can 2HKO. Regression tests cover the ability, speed and KO thresholds.
- Stat-lowering move penalties now cover Contrary and Mirror Armor (−20), Clear Body / White Smoke / Full Metal Body and Clear Amulet (−10), Hyper Cutter / Keen Eye / Big Pecks (−10), and Defiant / Competitive (−8) when their stat can rise and the target has a corresponding physical/special move. Covert Cloak, Shield Dust, Frozen Mist and Mist are also considered for secondary stat drops. Partner-target handling preserves the source distinction: Contrary/Defiant/Competitive are not penalized when targeting an ally, while Mirror Armor remains a bad partner target.
- A frozen trainer receives +10 for a damaging Fire move in singles and +20 in doubles.
- Doubles damage scoring now preserves the full hit points for a 50%+ flinch secondary only when the attacker moves first and the target is not protected by Inner Focus or Substitute.

These are source-derived model improvements, not proof of complete ROM parity. Other ability interactions and live-battle confirmation still need work.

### P1 — switch-in and switch-out edge cases

- Preserve the separate decision and replacement scorers.
- Regression tests now cover the 25% voluntary-switch skip and 50% tie break; priority/speed-based emergency KO switching and the 20% HP cutoff; only-bad-move/no-usable-move conditions; entry-hazard and recovery-switch thresholds; 1-HP and three-hit survival; Natural Cure/Regenerator; Yawn/sleep and Perish Song conditions; severe stat drops; residual damage; recent-switch cooldown tracking (through the switch-in turn and the following turn); and voluntary/forced tag-partner roster isolation.
- Remaining switch validation: whether the predicted-move KO check applies an accuracy threshold or uses raw damage potential; doubles mid-turn ordering and cooldown interactions with a faster partner's selected move; and the complete Yawn/Perish Song switch sequence. These need source/live confirmation.
- Keep the 96% bench damage assumption marked unverified. The observed cache bug means a benched Pokémon's own damage must not be allowed to influence its replacement score unless the experiment explicitly changes the cache.

### P1 — doubles

The initial comparison found that the current implementation awarded damage points to every damaging candidate. This was corrected on `cloudflare-workers-deploy`: it now selects one best damaging move per target, uses the battle RNG to break equal-point move ties, and leaves other effective attacks at the base score. Additional corrections distinguish -30 type immunity from -40 ability absorption, remove the KO bonus into Destiny Bond, recognize 50%+ secondary effects in either `secondary` or `secondaries`, and use predicted player move order for partner coordination. Regression assertions cover best-move selection and both no-effect penalties. The full GitHub Actions workflow passed on commit `6400ce6` (workspace typecheck, app build, ability/shard tests, battle-engine smoke test, and shop-item test). These changes still require in-game validation. Implemented on `cloudflare-workers-deploy` (source-derived; still requires live doubles validation):
- The faster trainer active is processed first by Speed; the slower active receives the faster partner's selected move and target.
- Only the best damaging move per target receives the damage bonus; equal-scoring move ties use the battle RNG.
- The slower partner treats a target as already handled when the faster partner is predicted to act first and deal enough damage to KO it. It avoids spending its own attack or status move on that target.
- Spread moves aggregate damage points across both foes.
- The documented -3 ally-hit penalty applies to damaging `allAdjacent` moves when the trainer's living partner would take damage. It does not apply to `allAdjacentFoes`/single-target moves or when the partner is immune.
- When the opposing side has Wide Guard, the AI removes spread moves from best-per-target damage scoring on a 75% RNG check, preserving the 25% chance to score them normally. Regression tests verify the probability, no-Wide-Guard path, and spread-move exclusion.

Implemented on `cloudflare-workers-deploy` (source-derived; still needs live tag-battle validation):
- Tag-battle partner Pokemon on p1 are routed through trainer policy and now receive the same doubles role/damage scoring and target tie-break rules as p2 trainer Pokemon.
- Campaign IV coverage and set-conversion audits include every encoded doubles partner, not only the lead trainer's team. Campaign simulation is disabled unless every required partner team is explicitly marked `encoded` and contains its complete lineup.
- Campaign replay now records and displays the NPC partner team separately from the user's captured team. Automated tag-partner integration tests run both Brendan tag-battle records through the battle engine and assert Masquerain's Intimidate activation; the smoke fixture uses harmless targets to isolate partner wiring, not to claim live AI parity.
- Voluntary and forced switches in tag battles are restricted to the matching player or partner roster; partner-controlled switches use trainer switch-in scoring.
- Role-specific D6 target selection: per-target move ties are resolved first; attacker roles compare KOs (including a faster partner's hit), then predicted threat, Mega-Evolved/Dynamaxed targets, and the 25% harder-hit preference / coin flip. Support roles use random target ties.
- Protect-from-partner coordination adds the documented role-specific bonus only when the faster ally's all-adjacent/all-target move can actually damage the slower Pokemon (+15 All-Out Attacker, +12 Trick Room Attacker, +14 other roles); absorption and other immunities suppress the bonus. Regression tests cover role values, single-target exclusion and an absorb-ability case.
- In tag battles, the NPC partner receives the faster player's selected move as its partner decision, enabling the same duplicate-target and Protect coordination.
- Doubles post-KO switch-in scores are summed across both live opposing Pokemon; regression coverage verifies per-foe Speed and defensive contributions.

Remaining doubles gaps:
- Positive partner-target scoring now covers absorb abilities and the documented Justified, Rattled and Steam Engine triggers, using the source's 101 minimum target threshold; partner candidates below 101 are discarded. Exact status/support-target move weights and any additional ability synergies remain unmodeled.
- Voluntary and forced tag-partner roster isolation now has regression coverage. Doubles switch-in cooldown is represented by the battle turn it expires on, so the “just switched in this turn or last” restriction cannot persist merely because the 25% switch-skip roll bypassed the remaining checks. Tests cover the switch-in and following-turn boundary, plus cooldown state on voluntary and forced tag switches.
- Faster-actor coordination now also passes a player's selected move to a slower NPC tag partner's trainer policy; the partner can Protect from a damaging spread move selected by the player when that move would actually hit it. This remains source-derived and requires live tag-battle validation.
- Remaining doubles mid-turn switch ordering and the complete Yawn/Perish Song switch sequence still need broader scenario coverage and live validation.

Do not infer doubles correctness from singles tests.

### P1 — field effects and boss exceptions

The mechanics engine can represent weather, terrain, side conditions, and several pseudo-weather states. The AI policy now has partial source-derived scoring for Rain Dance, Sunny Day, Sandstorm, Hail/Snowscape, Electric/Grassy/Misty/Psychic Terrain, and Aurora Veil setup. Weather checks use selected abilities, moves, items, and opposing Morning Sun/Thunder interactions; terrain checks include grounded Yawn prevention and doubles setup/team-support/Expanding Force interactions.

These handlers are still incomplete and have not been live-validated in later bosses. Build explicit scenarios for permanent/extended weather; Trick Room; Gravity; Magic Room; Wonder Room; screens; Tailwind; hazards; and boss-specific fields. Track both the mechanics effect and the AI's scoring reaction. The beta itself lists unresolved special battle IDs (0x10 and 0x12) and has not live-tested later-game field-heavy bosses.

## Manual Brendan battle evidence

This is a separate, user-observed validation set. It must not be conflated with the broad pre-Brendan research-team simulations or with other battle attempts.

Verified randomized Brendan movesets recorded by the user:
- Treecko: Power-Up Punch, Bullet Seed, Drain Punch, Rock Tomb.
- Corphish: Aqua Jet, Aerial Ace, Rock Tomb, Knock Off.
- Numel: Ancient Power, Flame Charge, Rock Tomb, Bulldoze.
- Meditite: Rock Tomb was observed; its full four-move set is not established by the available notes.

The source-backed Viridian Forest trainer record additionally specifies these abilities/items: Meditite — Pure Power / Muscle Band; Corphish — Adaptability / Mystic Water; Numel — Simple / Passho Berry; Treecko — Unburden / Oran Berry. The user's actual randomized player-side team and ability/item state must still be taken from the run, not inferred from this trainer record. Numel's Simple ability is now included in a regression for Flame Charge's secondary Speed boost; damaging moves with positive stat-boost secondaries receive role-aware setup value when the target survives the hit. The classifier now reads self-targeted secondary boosts as well as direct boosts, so Treecko's Power-Up Punch and Numel's Flame Charge are correctly recognized as setup moves.

Observed battle facts recorded across the user's notes:
- Yamask took Rock Tomb damage from Meditite and then KO'd it with Shadow Ball.
- Treecko's observed attacks included Bullet Seed (6 HP), Power-Up Punch (2 HP), and Rock Tomb (6 HP) against the user's active Pokemon before the eventual KO sequence.
- Corphish's recorded moves include Aqua Jet and Knock Off. The user deliberately used Tirtouga as an Aqua Jet switch-in and then used Totodile as the answer to Corphish. One detailed record notes Knock Off removing Tirtouga's Twisted Spoon and dealing 11 total HP loss; another records the Tirtouga switch-in at 9/48 HP. Preserve these as separate recorded observations rather than assuming they are one identical turn sequence.
- Numel's recorded moves include Bulldoze, Ancient Power, and Flame Charge. Bulldoze KO'd Koffing in one recorded line; Ancient Power dealt 14 damage to Tirtouga, Flame Charge dealt 2, and another Bulldoze left Tirtouga at 12 HP before Spirit Shackle KO'd Numel.
- The user reported that the earlier Team Check prediction missed important move choices and switch timing. The user deliberately pivoted Tirtouga into the expected Aqua Jet and later used Totodile against Corphish; against Numel, the user switched Koffing out after Bulldoze rather than leaving it in.

Validation rule: the next Brendan replay must use the exact verified opponent movesets above, preserve the user's actual randomized player team and abilities, and compare each trainer move/switch decision against the observed turn log. Do not replace these with a strongest-team optimizer or assume an unrecorded move/turn order.

- Implemented from this evidence: damaging moves absorbed by the target's ability are now rejected explicitly before damage scoring. The Corphish-versus-Tirtouga regression proves Aqua Jet is invalid into Dry Skin and that Knock Off remains viable while removing the Twisted Spoon. This catches cases where the calculator's raw damage result alone did not reliably encode the ability immunity. The verified Brendan trainer record is now also tested against the user's exact Treecko, Corphish, and Numel move lists and their recorded abilities; the source-data typo `Pow-Up Punch` was corrected to `Power-Up Punch`. Knock Off also retains its item-removal score if the damage calculator cannot resolve the move or returns a zero-damage estimate in a partial battle fixture, rather than incorrectly treating it as unusable.

## Calibration matrix

Use a controlled, diverse set of teams from the full randomized encounter pool available before Brendan. The goal is coverage, not a single optimized six.

For each stage, vary:
- type profiles: immunity/absorb, single resistance, multiple weaknesses, dual types, neutral matchups;
- battle roles: fast attacker, slow attacker, bulky wall, setup sweeper, status support, pivot, hazard setter, priority user, weather/terrain abuser;
- abilities: damage immunity/absorb, speed weather abilities, Unaware, Mold Breaker family, Magic Bounce, status immunity, contact punishment, Intimidate;
- speed relationships: clearly faster/slower, ties, priority brackets, Trick Room;
- move patterns: guaranteed KO, roll-dependent KO, strongest non-KO, status vs attack ties, multi-hit, recoil, fixed damage, protection, pivot, forced lock;
- switch patterns: predicted attack into absorber, predicted switch, repeated A-B-A switches, faint replacement, hazards on entry, last healthy party member;
- fields: no field, weather, each terrain, Trick Room, screens/Tailwind, hazards, and boss-specific persistent effects.

Run the same scenarios at:
1. early game / Brendan calibration;
2. mid-game bosses;
3. late-game bosses;
4. Elite Four and Champion;
5. doubles and special field-effect fights.

For every scenario, record the game-observed action, model prediction, confidence label, and why they differ. A model that predicts the wrong action must be corrected at the rule level; do not tune campaign win rate to hide individual decision errors.

## No-desktop workflow

The beta's live viewer requires the mGBA 0.11 development build and its breakpoint API; Pizza Boy cannot run that Lua debugger. Without desktop mGBA, use:
- the beta's decompiled/code-derived rules as hypotheses;
- controlled battles on the user's Pizza Boy save;
- a short manual decision record (battle state, player active/bench, enemy active/bench, field, move options, enemy action, player action);
- simulator replays and targeted unit tests.

Do not claim that manual observations expose internal move scores. They only establish the action the game actually chose.

## Production boundaries

- The full pre-Brendan randomized pool is for research/calibration only.
- Production Nuzlocke Team Check continues to use only the user's actual captured living Pokémon, with deaths preserved.
- Keep work on `cloudflare-workers-deploy`; do not modify `main`.
- Do not deploy without explicit user authorization.
