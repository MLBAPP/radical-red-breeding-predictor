import { useState, type ReactNode } from 'react';
import SpeciesSprite from '@/components/species-sprite';
import type { SpeciesRecord } from '@/lib/breeding-engine';
import { useLoadedSave } from '@/contexts/save-context';
import { getAbilityPrediction } from '@/lib/ability-randomizer';

export default function PokemonInfoCard({ species, mode = 'popup', activeTab, onTabChange, children }: { species: SpeciesRecord; mode?: 'hover' | 'popup'; activeTab?: 'info' | 'stats'; onTabChange?: (tab: 'info' | 'stats') => void; children?: ReactNode }) {
  const [localTab, setLocalTab] = useState<'info' | 'stats'>('info');
  const tab = activeTab ?? localTab;
  const changeTab = (next: 'info' | 'stats') => { setLocalTab(next); onTabChange?.(next); };
  const { save } = useLoadedSave();
  const abilityPrediction = getAbilityPrediction(species, save);
  const stats = species.baseStats;
  const statTone = (value: number) => value < 50 ? 'is-poor' : value < 90 ? 'is-average' : 'is-good';

  return (
    <section className="rr-pokemon-card" aria-label={`${species.name} details`}>
      {mode === 'popup' && <div className="rr-pokemon-card-tabs" role="tablist" aria-label="Pokémon information">
        <button type="button" role="tab" aria-selected={tab === 'info'} className={tab === 'info' ? 'is-active' : ''} onClick={() => changeTab('info')}>Info</button>
        <button type="button" role="tab" aria-selected={tab === 'stats'} className={tab === 'stats' ? 'is-active' : ''} onClick={() => changeTab('stats')}>Stats</button>
      </div>}
      {mode === 'hover' || tab === 'info' ? (
        <div className="rr-pokemon-card-face rr-pokemon-card-front">
          <div className="rr-pokemon-identity-row">
            <SpeciesSprite speciesId={species.id} name={species.name} size="large" />
            {mode === 'popup' && tab === 'info' && children}
          </div>
          <h3>{species.name}</h3>
          {mode === 'popup' && tab === 'info' && <>
            <div className="rr-card-section-label">TYPE</div>
            <div className="rr-card-types">{(species.types ?? []).map((type) => <span key={type} className={`rr-type rr-type-${type.toLowerCase()}`}>{type}</span>)}</div>
            <div className="rr-card-section-label rr-card-ability-heading">ABILITIES</div>
            <dl className="rr-card-abilities">
              {abilityPrediction.slots.map((slot) => <div className="rr-card-ability-row" key={slot.slot}>
                <dt><span className={`rr-ability-kind ${slot.slot === 'Hidden' ? 'is-hidden' : 'is-regular'}`}>{slot.slot === 'Hidden' ? 'HIDDEN' : 'REGULAR'}</span><span>{slot.slot === 'Hidden' ? 'Hidden Ability' : `Regular Ability ${slot.slot}`}</span></dt>
                <dd>{abilityPrediction.isVerifiedForSave ? `${slot.originalName ?? 'N/A'} → ${slot.randomizedName ?? 'N/A'}` : slot.originalName ?? 'N/A'}</dd>
              </div>)}
            </dl>
            {abilityPrediction.randomizationEnabled && <p className="rr-card-randomized-ability">{abilityPrediction.isVerifiedForSave ? 'Randomized abilities verified for this save.' : 'Randomized ability mapping is not verified for this save.'}</p>}
          </>}
          {mode === 'hover' && <><div className="rr-card-section-label">TYPE</div>
          <div className="rr-card-types">{(species.types ?? []).map((type) => <span key={type} className={`rr-type rr-type-${type.toLowerCase()}`}>{type}</span>)}</div>
          <div className="rr-card-section-label rr-card-ability-heading">ABILITIES</div>
          <dl className="rr-card-abilities">
            {abilityPrediction.slots.map((slot) => (
              <div className="rr-card-ability-row" key={slot.slot}>
                <dt><><span className={`rr-ability-kind ${slot.slot === 'Hidden' ? 'is-hidden' : 'is-regular'}`}>{slot.slot === 'Hidden' ? 'HIDDEN' : 'REGULAR'}</span><span>{slot.slot === 'Hidden' ? 'Hidden Ability' : `Regular Ability ${slot.slot}`}</span></></dt>
                <dd>{abilityPrediction.isVerifiedForSave ? `${slot.originalName ?? 'N/A'} → ${slot.randomizedName ?? 'N/A'}` : slot.originalName ?? 'N/A'}</dd>
              </div>
            ))}
          </dl>
          {abilityPrediction.randomizationEnabled && <p className="rr-card-randomized-ability">{abilityPrediction.isVerifiedForSave ? 'Randomized abilities verified for this save.' : 'Randomized ability mapping is not verified for this save.'}</p>}</>}
        </div>
      ) : (
        <div className="rr-pokemon-card-face rr-pokemon-card-back">
          {stats ? <dl className="rr-base-stats">
            <div className={statTone(stats.hp)}><dt>HP</dt><dd>{stats.hp}</dd></div>
            <div className={statTone(stats.attack)}><dt>Attack</dt><dd>{stats.attack}</dd></div>
            <div className={statTone(stats.defense)}><dt>Defense</dt><dd>{stats.defense}</dd></div>
            <div className={statTone(stats.specialAttack)}><dt>Special Attack</dt><dd>{stats.specialAttack}</dd></div>
            <div className={statTone(stats.specialDefense)}><dt>Special Defense</dt><dd>{stats.specialDefense}</dd></div>
            <div className={statTone(stats.speed)}><dt>Speed</dt><dd>{stats.speed}</dd></div>
            <div className={`rr-base-stat-total ${statTone(species.baseStatTotal ?? 0)}`}><dt>Base Stat Total</dt><dd>{species.baseStatTotal ?? 0}</dd></div>
          </dl> : <p>Base stats unavailable.</p>}
        </div>
      )}
    </section>
  );
}
