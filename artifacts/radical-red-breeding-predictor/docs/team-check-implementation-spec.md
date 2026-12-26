# Team Check — Radical Red 4.1 Hardcore Implementation Specification

Target repository: `MLBAPP/radical-red-breeding-predictor`
Target branch: `cloudflare-workers-deploy`
App directory: `artifacts/radical-red-breeding-predictor`

## Product goal

Add a Team Check feature to the existing Radical Red 4.1 randomized Nuzlocke companion app. It evaluates the player's actual captured roster and determines the furthest required trainer battle the living roster can reliably clear. It must model the user's Hardcore rules and randomized run rather than behave like a generic team builder.

Do not deploy through Vercel or introduce Vercel configuration. Work on the specified GitHub branch only. Do not change `main`.

## Existing app integration

- Reuse the existing locally loaded Radical Red save and save-version confirmation.
- Reuse the Nuzlocke page's captured/failed/dead encounter log as the only roster source.
- Automatically populate the Team Check roster from caught Pokémon.
- Dead Pokémon remain visible as dead but cannot be selected for simulation.
- Do not add a separate manual roster-entry flow or duplicate roster search.
- Use the actual randomized species, ability, learnset and save metadata already supported by the app.
- Keep save-derived and verified information distinct from assumptions. Mark unsupported data as N/A / NOT AVAILABLE; never silently substitute vanilla assumptions.

## Nuzlocke rules

- Standard Nuzlocke rules; no custom clauses.
- One encounter per named location. The first eligible encounter is the location's encounter. If it faints, escapes, or is not caught, that location is used up.
- Static encounters do not create an additional encounter if the wild encounter for that location has already been used.
- No duplicate clause and no static encounter clause.
- Species/form/evolution changes do not create additional encounter opportunities.
- Team Check only considers Pokémon recorded as caught on the current Nuzlocke page.
- Starter selection controls the rival branch. Preserve the original starter-slot order. Because species are randomized, resolve the rival's randomized replacement using the corresponding randomized starter slot; do not assume the rival still has the vanilla starter species and do not create a fourth branch.

## Battle progression and scope

- Include only required trainer/boss battles, including required rivals, Gym Leaders, required bosses, Elite Four and Champion.
- Exclude optional trainers, optional bosses and wild battles.
- Use the supplied Radical Red 4.1 Hardcore Bosses reference PDF as internal opponent data. Never display opponent movesets, stats, held items, abilities, battle effects or detailed battle guides in the user-facing app.
- Pokémon Tower Grunt 3 is a required campaign battle and must not be skipped. The reference identifies Brendan as the doubles partner but does not provide his partner team; keep the battle in progression and block full-campaign simulation with an explicit NOT AVAILABLE partner-data warning until that team is verified. Never substitute another Brendan team.
- Trainer index notes: Brock, Misty and Lt. Surge rematches are required to unlock Koga and should be included; Erika rematch is marked optional and should be skipped. Juggler Kayden and Koga are included.
- Rival branch is determined by the player's selected starter. The three reference branches correspond to rival Squirtle, Charmander or Bulbasaur; randomized species replace the rival's starter slot.
- Route 21's early grass encounter must be placed immediately after Pallet Town becomes available following delivery of Oak's Parcel. Do not leave it only in the later surfing/fishing progression.
- Full encounter-location/method audit against Radical Red Tracker remains a validation task; do not claim it is complete until checked.

## Team selection and simulation

- For each normal required battle, evaluate the entire living captured roster and choose the strongest legal team combination. Different normal battles may use different teams.
- Assume all living eligible roster members can be trained to the upcoming boss level cap, including newly caught Pokémon. Do not apply an underlevel penalty.
- Team Check may optimize legal moves, abilities, natures, held items, evolution state and team composition.
- Evolution is a strategic decision, not an automatic rule. Evaluate the form's stats, typing, ability choices and legal moves against the upcoming opponent.
- A battle is considered cleared only if a strategy wins at least 8 out of 10 simulated attempts, accounting for damage rolls and critical hits. 8/10, 9/10 and 10/10 qualify; below 8/10 does not.
- If the search fails to find a qualifying strategy, report “no qualifying strategy found.” Do not claim that the fight is mathematically unwinnable.
- Show only the furthest required fight the roster can get through and an appropriate concise result. Do not reveal opponent team data or identify which individual Pokémon carried or failed.

## Tag battles and NPC partners

- Treat the player's roster and the NPC partner's fixed roster as separate three-Pokémon parties, even though the battle engine represents them on the same doubles side.
- The player may only voluntarily or forcibly switch among the player's own living roster; the NPC partner may only switch among the partner's own living roster.
- Partner Pokémon are not eligible for player team optimization, capture tracking, or persistent player-party HP/PP updates.
- Partner-controlled Pokémon use trainer AI move scoring, including doubles roles, target selection and switch-in scoring; player-controlled Pokémon retain player policy.
- A trainer-controlled Pokémon may target its own partner only for a modeled positive ability trigger meeting the source's 101 score threshold; ordinary damaging or harmful status moves into the partner are rejected.
- Use source-verified partner lineups for Pokémon Tower Grunt 3, the Silph Co. Ariana/Archer tag battle, and Cerulean Cave Giovanni. Do not infer or invent a partner team when its source data is missing.

## Moves, TMs, nature, ability and items

- TMs are reusable: any number of eligible Pokémon can learn the same TM.
- Move relearner can be used at any time outside the E4 to restore/relearn legal moves.
- Legal moves are limited to randomized learnset moves available by the current level cap and TMs actually obtainable by that point.
- Nature changes are available once the in-game service is available; the simulator may optimize nature thereafter.
- Ability changes become available in Saffron City. Once unlocked, assume unlimited Ability Pills; no money or pill inventory tracking is needed.
- Shop-held items may be purchased in unlimited quantities, subject to actual progression and availability.
- One-time rewards, quest rewards and one-time finds are available only once and only after their unlock/progression point.
- Do not use items or moves before they are obtainable.

## Recovery, B2B and resources

### Normal battles
- Pokémon should be at full HP and PP before each normal required fight, except when fights are explicitly back-to-back.
- Outside battles, Bag items can be used.
- Poké Vials heal the living team (HP, PP and status) and do not revive fainted Pokémon.
- Pokémon Centers restore the team and refill all six Poké Vials.
- Team Check must respect available resources and recovery opportunities. Do not assume unlimited healing or PP restoration.
- Before a recovery sequence, regular healing/status/PP items must have been purchased and still be in inventory. Team Check should track purchases and consumption when this matters.

### Back-to-back (B2B) battles
- B2B means the next trainer approaches immediately after the first trainer is defeated and the player returns to the overworld. There is no opportunity to act or prepare.
- Carry forward current HP, remaining PP, status conditions, fainted Pokémon and consumed held items.
- A consumed held item stays consumed and is unavailable in the next B2B fight. Do not automatically replace or reset it.
- Do not allow PC access, Bag usage, Poké Vials, move changes, evolution preparation, nature/ability changes or any other between-fight preparation in a B2B sequence.
- Unconsumed held items remain equipped.

### Global Hardcore battle restriction
- Bag is disabled during every battle, not just the E4. No item usage during combat.
- Regular items can be used outside battles, subject to prior purchase and remaining inventory.

## PC access

- Outside the E4, PC access is available anywhere the Start/Pause menu can be used, including caves such as Diglett's Cave. Pokémon can be deposited, withdrawn and rearranged.
- During the E4, PC access is disabled.

## Elite Four gauntlet

- Treat the E4 plus Champion as one consecutive five-battle gauntlet.
- Before entering, choose the strongest six Pokémon from the living captured roster and lock the team for the entire gauntlet.
- No PC access, Poké Vials, nature changes or ability changes during the gauntlet.
- The six-Pokémon roster remains locked throughout the gauntlet.
- TM use and Move Relearner access are available between each consecutive Elite Four battle, including between Lance and the Champion. The simulator may legally re-optimize moves for the next opponent at those transition points.
- Movesets are locked only for the duration of each individual battle; do not carry an E4-wide move lock from one battle to the next.
- The four in-game toggles Auto Run, Infinite Repel, Poké Vials and Time Changer are disabled during the E4.
- The Bag is disabled during each battle, as it is throughout the game.
- Regular in-game items (healing, status and PP restoration) are allowed between E4 battles. Assume sufficient quantities are available; no inventory tracking is required for the E4.
- No items can be used during an E4 battle.
- Carry HP, PP, status, fainted Pokémon and consumed held items through the gauntlet. Consumed berries/items do not reappear for later battles.
- Simulate the full gauntlet consecutively; a team that only counters the Champion is not sufficient.

## Data and validation tasks before claiming feature completeness

1. Verify complete required trainer/boss progression and exact battle order against the supplied Hardcore PDF.
2. Identify and encode every B2B sequence accurately.
3. Verify Pokémon Center checkpoints and Poké Vial refill points.
4. Verify TM, move-relearner, nature, ability and held-item availability by progression.
5. Verify shops, prices and one-time item rewards where resource tracking requires them.
6. Complete the encounter location/method comparison against Radical Red Tracker, including early Route 21 placement.
7. Validate starter/rival randomized slot mapping.
8. Test save roster integration, dead/caught states and save changes.
9. Validate battle simulation results and clearly distinguish a search failure from proof of impossibility.
10. Run the project's typecheck and existing tests, and add focused tests for new logic.

## UX and privacy of opponent data

- Team Check should be a player-facing readiness/progression tool, not a public opponent database.
- Do not show enemy teams, stats, movesets, abilities, held items or battle strategy details.
- Communicate the furthest qualifying required battle and concise readiness information.
- Clearly label missing or unsupported source data rather than inventing it.
