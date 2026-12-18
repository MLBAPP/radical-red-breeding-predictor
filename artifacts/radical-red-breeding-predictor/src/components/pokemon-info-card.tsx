import { useEffect, useRef, useState } from 'react';
import SpeciesSprite from '@/components/species-sprite';
import type { SpeciesRecord } from '@/lib/breeding-engine';
import { useLoadedSave } from '@/contexts/save-context';
import { getAbilityPrediction } from '@/lib/ability-randomizer';
import { species as allSpecies } from '@/lib/run-data';
import abilityDescriptionData from '@/data/ability-descriptions.json';

const abilityDescriptions = abilityDescriptionData.descriptions as Record<string, { name: string; shortEffect: string; effect: string; source: string }>;
const normalizeAbilityName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

export default function PokemonInfoCard({ species, mode = 'popup', activeTab, onTabChange, previousEvolution, nextEvolution, previousEvolutionRequirement, nextEvolutionRequirement, onPreviousEvolution, onNextEvolution, onSelectMega }: { species: SpeciesRecord; mode?: 'hover' | 'popup'; activeTab?: 'info' | 'stats'; onTabChange?: (tab: 'info' | 'stats') => void; previousEvolution?: string; nextEvolution?: string; previousEvolutionRequirement?: string; nextEvolutionRequirement?: string; onPreviousEvolution?: () => void; onNextEvolution?: () => void; onSelectMega?: (speciesId: number) => void }) {
  const [localTab, setLocalTab] = useState<'info' | 'stats'>('info');
  const [activeAbility, setActiveAbility] = useState<{ name: string; description: string; source: string } | null>(null);
  const abilityPopoverRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (activeAbility && !abilityPopoverRef.current?.contains(event.target as Node)) setActiveAbility(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveAbility(null);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeAbility]);
  const showAbilityDescription = (name?: string) => {
    const abilityName = name?.trim();
    if (!abilityName) return;
    const entry = abilityDescriptions[normalizeAbilityName(abilityName)];
    setActiveAbility({
      name: abilityName,
      description: entry?.effect?.trim() || `The exact effect of ${abilityName} could not be confirmed in the available Radical Red ability references. This description is shown instead of leaving the ability information blank.`,
      source: entry?.source ?? 'Unverified Radical Red ability reference',
    });
  };
  const abilityNameButton = (name?: string) => name ? <button type="button" className="rr-ability-name-button" onClick={(event) => { event.stopPropagation(); showAbilityDescription(name); }} aria-haspopup="dialog">{name}</button> : <span>N/A</span>;
  const tab = activeTab ?? localTab;
  const changeTab = (next: 'info' | 'stats') => { setLocalTab(next); onTabChange?.(next); };
  const { save } = useLoadedSave();
  const abilityPrediction = getAbilityPrediction(species, save);
  const stats = species.baseStats;
  const megaBaseName = species.name.replace(/-Mega(?:-[XY])?$/i, '');
  const isMegaForm = /-Mega(?:-[XY])?$/i.test(species.name);
  const megaForms = allSpecies.filter((entry) => entry.name.toLowerCase().startsWith((megaBaseName + '-Mega').toLowerCase()) && /^-Mega(?:-[XY])?$/i.test(entry.name.slice(megaBaseName.length))).sort((a, b) => a.name.localeCompare(b.name));
  const baseForm = isMegaForm ? allSpecies.find((entry) => entry.name.toLowerCase() === megaBaseName.toLowerCase()) : undefined;
  const statTone = (value: number) => value < 60 ? 'is-poor' : value < 100 ? 'is-average' : 'is-good';
  const typeColor = (type: string) => ({ Normal: '#A8A77A', Fire: '#EE8130', Water: '#6390F0', Electric: '#F7D02C', Grass: '#7AC74C', Ice: '#96D9D6', Fighting: '#C22E28', Poison: '#A33EA1', Ground: '#E2BF65', Flying: '#A98FF0', Psychic: '#F95587', Bug: '#A6B91A', Rock: '#B6A136', Ghost: '#735797', Dragon: '#6F35FC', Dark: '#705746', Steel: '#B7B7CE', Fairy: '#D685AD' } as Record<string, string>)[type] ?? '#718096';
  const statColor = (value: number) => value < 60 ? '#e34d55' : value < 100 ? '#e6c34e' : '#45c47c';
  const statBar = (label: string, value: number) => <div className="rr-stat-row" key={label}><div className="rr-stat-label"><dt>{label}</dt><dd>{value}</dd></div><div className="rr-stat-track" role="meter" aria-label={`${label}: ${value} out of 255`} aria-valuemin={0} aria-valuemax={255} aria-valuenow={value}><span className={`rr-stat-fill ${statTone(value)}`} style={{ width: `${Math.min(100, Math.max(0, value / 255 * 100))}%`, "--rr-stat-color": statColor(value) } as React.CSSProperties} /></div></div>;

  return (
    <section className="rr-pokemon-card" aria-label={`${species.name} details`}>
      {mode === 'popup' && <div className="rr-pokemon-card-tabs" role="tablist" aria-label="Pokémon information">
        <button type="button" role="tab" aria-selected={tab === 'info'} className={tab === 'info' ? 'is-active' : ''} onClick={() => changeTab('info')}>Info</button>
        <button type="button" role="tab" aria-selected={tab === 'stats'} className={tab === 'stats' ? 'is-active' : ''} onClick={() => changeTab('stats')}>Stats</button>
      </div>}
      {mode === 'hover' || tab === 'info' ? (
        <div className="rr-pokemon-card-face rr-pokemon-card-front">
          <div className={`rr-pokemon-identity-row ${mode === 'popup' ? 'has-evolution-controls' : ''}`}>
            {mode === 'popup' && previousEvolution && <div className="rr-evolution-control is-left"><button type="button" className="rr-sprite-evolution-arrow is-left" onClick={onPreviousEvolution} aria-label={`Previous evolution: ${previousEvolution}`} title={previousEvolution}>‹</button>{previousEvolutionRequirement && <span className="rr-evolution-requirement">{previousEvolutionRequirement}</span>}</div>}
            <SpeciesSprite speciesId={species.id} name={species.name} size="large" />
            {mode === 'popup' && nextEvolution && <div className="rr-evolution-control is-right"><button type="button" className="rr-sprite-evolution-arrow is-right" onClick={onNextEvolution} aria-label={`Next evolution: ${nextEvolution}`} title={nextEvolution}>›</button>{nextEvolutionRequirement && <span className="rr-evolution-requirement">{nextEvolutionRequirement}</span>}</div>}
          </div>
          <h3>{species.name}</h3>
          {mode === 'popup' && tab === 'info' && <>
            <div className="rr-card-section-label">TYPE</div>
            <div className="rr-card-types">{(species.types ?? []).map((type) => <span key={type} className={`rr-type rr-type-${type.toLowerCase()}`} style={{ "--rr-type-color": typeColor(type) } as React.CSSProperties}>{type}</span>)}</div>
            {(megaForms.length > 0 || (isMegaForm && baseForm)) && <div className="rr-mega-links"><div className="rr-card-section-label">{isMegaForm ? "BASE POKÉMON" : "MEGA EVOLUTION"}</div><div className="rr-mega-link-list">{isMegaForm && baseForm && <button type="button" className="rr-mega-link" onClick={() => onSelectMega?.(baseForm.id)} disabled={!onSelectMega}><SpeciesSprite speciesId={baseForm.id} name={baseForm.name} size="small" /><span>{baseForm.name}</span></button>}{!isMegaForm && megaForms.map((mega) => <button type="button" className="rr-mega-link" key={mega.id} onClick={() => onSelectMega?.(mega.id)} disabled={!onSelectMega}><SpeciesSprite speciesId={mega.id} name={mega.name} size="small" /><span>{mega.name.replace(megaBaseName + "-Mega", "Mega").replace(/-([XY])$/i, " $1")}</span></button>)}</div></div>}
            <div className="rr-card-section-label rr-card-ability-heading">ABILITIES</div>
            <dl className="rr-card-abilities">
              {abilityPrediction.slots.map((slot) => <div className="rr-card-ability-row" key={slot.slot}>
                <dt><span className={`rr-ability-kind ${slot.slot === 'Hidden' ? 'is-hidden' : 'is-regular'}`}>{slot.slot === 'Hidden' ? 'HIDDEN' : 'REGULAR'}</span><span>{slot.slot === 'Hidden' ? 'Hidden Ability' : `Regular Ability ${slot.slot}`}</span></dt>
                <dd>{abilityPrediction.isVerifiedForSave && slot.randomizedName ? <>{abilityNameButton(slot.originalName)} <span className="rr-ability-arrow">→</span> {abilityNameButton(slot.randomizedName)}</> : abilityNameButton(slot.originalName)}</dd>
              </div>)}
            </dl>
          </>}
          {mode === 'hover' && <><div className="rr-card-section-label">TYPE</div>
          <div className="rr-card-types">{(species.types ?? []).map((type) => <span key={type} className={`rr-type rr-type-${type.toLowerCase()}`}>{type}</span>)}</div>
          <div className="rr-card-section-label rr-card-ability-heading">ABILITIES</div>
          <dl className="rr-card-abilities">
            {abilityPrediction.slots.map((slot) => (
              <div className="rr-card-ability-row" key={slot.slot}>
                <dt><><span className={`rr-ability-kind ${slot.slot === 'Hidden' ? 'is-hidden' : 'is-regular'}`}>{slot.slot === 'Hidden' ? 'HIDDEN' : 'REGULAR'}</span><span>{slot.slot === 'Hidden' ? 'Hidden Ability' : `Regular Ability ${slot.slot}`}</span></></dt>
                <dd>{abilityPrediction.isVerifiedForSave && slot.randomizedName ? <>{abilityNameButton(slot.originalName)} <span className="rr-ability-arrow">→</span> {abilityNameButton(slot.randomizedName)}</> : abilityNameButton(slot.originalName)}</dd>
              </div>
            ))}
          </dl></>}
        </div>
      ) : (
        <div className="rr-pokemon-card-face rr-pokemon-card-back">
          {stats ? <div className="rr-base-stats">
            {statBar('HP', stats.hp)}
            {statBar('Attack', stats.attack)}
            {statBar('Defense', stats.defense)}
            {statBar('Special Attack', stats.specialAttack)}
            {statBar('Special Defense', stats.specialDefense)}
            {statBar('Speed', stats.speed)}
            <div className="rr-base-stat-total"><dt>Base Stat Total</dt><dd>{species.baseStatTotal ?? 0}</dd></div>
          </div> : <p>Base stats unavailable.</p>}
        </div>
      )}
      {activeAbility && <div ref={abilityPopoverRef} className="rr-ability-description-popover" role="dialog" aria-label={`${activeAbility.name} ability description`} onClick={(event) => event.stopPropagation()}>
        <div className="rr-ability-description-header">
          <strong>{activeAbility.name}</strong>
          <button type="button" className="rr-ability-description-close" onClick={() => setActiveAbility(null)} aria-label="Close ability description">×</button>
        </div>
        <p>{activeAbility.description}</p>
        <span className="rr-ability-description-source">{activeAbility.source}</span>
      </div>}
    </section>
  );
}
