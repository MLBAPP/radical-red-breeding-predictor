import { useState } from 'react';
import SpeciesSprite from '@/components/species-sprite';
import type { SpeciesRecord } from '@/lib/breeding-engine';
import { useLoadedSave } from '@/contexts/save-context';
import { getAbilityPrediction } from '@/lib/ability-randomizer';

export default function PokemonInfoCard({
  species,
}: {
  species: SpeciesRecord;
}) {
  const [flipped, setFlipped] = useState(false);
  const { save } = useLoadedSave();
  const abilityPrediction = getAbilityPrediction(
    species,
    save,
  );
  const stats = species.baseStats;
  const total = species.baseStatTotal;

  return (
    <section
      className={`rr-pokemon-card${flipped ? ' is-flipped' : ''}`}
      aria-label={`${species.name} information card`}
    >
      <button
        type="button"
        className="rr-pokemon-card-inner"
        onClick={() => setFlipped((current) => !current)}
        aria-label={`Flip ${species.name} information card`}
        aria-pressed={flipped}
      >
        <div className="rr-pokemon-card-face rr-pokemon-card-front">
          <SpeciesSprite speciesId={species.id} name={species.name} size="large" />
          <h3>{species.name}</h3>
          <div className="rr-card-section-label">TYPE</div>
          <div className="rr-card-types">
            {(species.types ?? []).map((type) => (
              <span key={type} className={`rr-type rr-type-${type.toLowerCase()}`}>
                {type}
              </span>
            ))}
          </div>
          <div className="rr-card-section-label rr-card-ability-heading">ABILITIES</div>
          <dl className="rr-card-abilities">
            {abilityPrediction.slots.map((slot) => (
              <div className="rr-card-ability-row" key={slot.slot}>
                <dt>{slot.slot} ability</dt>
                <dd>
                  {abilityPrediction.isVerifiedForSave
                    ? `${slot.originalName ?? 'Unavailable'} → ${slot.randomizedName ?? 'Unavailable'}`
                    : abilityPrediction.randomizationEnabled
                      ? `Original: ${slot.originalName ?? 'Unavailable'}`
                      : slot.originalName ?? 'Unavailable'}
                </dd>
              </div>
            ))}
          </dl>
          {abilityPrediction.verificationNote && (
            <p className="rr-card-randomized-ability">
              {abilityPrediction.verificationNote}
            </p>
          )}
          <span className="rr-card-flip-label">Tap to view base stats</span>
        </div>

        <div className="rr-pokemon-card-face rr-pokemon-card-back">
          <h3>{species.name}</h3>
          {stats && (
            <dl className="rr-base-stats">
              <div><dt>HP</dt><dd>{stats.hp}</dd></div>
              <div><dt>Attack</dt><dd>{stats.attack}</dd></div>
              <div><dt>Defense</dt><dd>{stats.defense}</dd></div>
              <div><dt>Special Attack</dt><dd>{stats.specialAttack}</dd></div>
              <div><dt>Special Defense</dt><dd>{stats.specialDefense}</dd></div>
              <div><dt>Speed</dt><dd>{stats.speed}</dd></div>
              <div className="rr-base-stat-total"><dt>Total</dt><dd>{total ?? 0}</dd></div>
            </dl>
          )}
          <span className="rr-card-flip-label">Tap to view Pokémon info</span>
        </div>
      </button>
    </section>
  );
}
