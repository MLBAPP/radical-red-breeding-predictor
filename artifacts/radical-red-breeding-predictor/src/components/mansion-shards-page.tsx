import { useEffect, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
import { getGameCornerMappings, shardPools, species, speciesById } from '@/lib/run-data';
import SpeciesSprite from '@/components/species-sprite';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import { mapSpeciesFromRandomizerPool, selectRandomizerSpeciesPool, type RandomizerMetadata } from '@/lib/breeding-engine';
import { detectScaledSpeciesState, getScaledMilestonePool, SCALED_MILESTONES, type ScaledMilestoneValue } from '@/lib/scaled-species';

export default function MansionShardsPage() {
  const { save } = useLoadedSave();
  const [section, setSection] = useState<'shards' | 'game-corner'>('shards');
  const [availabilityView, setAvailabilityView] = useState<ScaledMilestoneValue>(() => {
    const saved = localStorage.getItem('rr-scaled-species-milestone');
    return saved === 'current' || SCALED_MILESTONES.some((item) => item.value === saved) ? saved as ScaledMilestoneValue : 'current';
  });
  const scaledState = detectScaledSpeciesState(Boolean(save?.analysis.flags.scaledSpeciesRandomizer), save?.analysis.scaledSpeciesEventFlags);
  const defaultPool = selectRandomizerSpeciesPool(randomizerMetadataData as RandomizerMetadata)?.pool ?? null;
  const pool = scaledState.enabled ? getScaledMilestonePool(availabilityView, scaledState.pool) : defaultPool;
  const supported = Boolean(save?.versionConfirmed && pool && (scaledState.enabled || isSupportedSave(save)));
  useEffect(() => { localStorage.setItem('rr-scaled-species-milestone', availabilityView); }, [availabilityView]);

  const shardRows = useMemo(() => {
    if (!supported || !save || !pool) return [];
    return shardPools.pools.map((group) => ({
      ...group,
      results: group.entries.map((entry) => {
        const intermediate = mapSpeciesFromRandomizerPool(entry.speciesId, save.analysis.trainerId, pool);
        const resultId = mapSpeciesFromRandomizerPool(intermediate, save.analysis.trainerId, pool);
        return speciesById.get(resultId) ?? null;
      }),
    }));
  }, [pool, save, supported]);

  const yellowResults = useMemo(() => {
    if (!supported || !save || !pool) return [];
    return species.filter((entry) => entry.name.startsWith('Pikachu-'))
      .sort((a, b) => a.id - b.id)
      .map((form) => speciesById.get(mapSpeciesFromRandomizerPool(form.id, save.analysis.trainerId, pool)) ?? null);
  }, [pool, save, supported]);

  const gameCornerMappings = useMemo(() => {
    if (!supported || !save || !pool) return [];
    return getGameCornerMappings(save.analysis.trainerId, pool);
  }, [pool, save, supported]);

  const colors = ['green', 'blue', 'red'] as const;
  const labels = ['Green Shard', 'Blue Shard', 'Red Shard'];

  return (
    <div className="rr-page rr-mansion-page">
      <nav className="rr-subnav" aria-label="Mansion Shards tools">
        <button type="button" className={section === 'shards' ? 'is-active' : ''} aria-pressed={section === 'shards'} onClick={() => setSection('shards')}>Mansion Shards</button>
        <button type="button" className={section === 'game-corner' ? 'is-active' : ''} aria-pressed={section === 'game-corner'} onClick={() => setSection('game-corner')}>Game Corner</button>
      </nav>

      {scaledState.enabled && <div className="rr-item-filter-row" aria-label="Scaled Species milestone preview"><label htmlFor="rr-mansion-milestone">Species milestone</label><select id="rr-mansion-milestone" value={availabilityView} onChange={(event) => setAvailabilityView(event.currentTarget.value as ScaledMilestoneValue)}><option value="current">Current save · {scaledState.checkpoint}</option>{SCALED_MILESTONES.map((milestone) => <option key={milestone.value} value={milestone.value}>{milestone.label} · {milestone.count.toLocaleString()} slots</option>)}</select></div>}

      {section === 'shards' ? (
        <section className="rr-shard-rows" aria-label="Calculated Mansion Shard results">
          {!supported || !pool ? (
            <p className="rr-shard-empty">Load and confirm a supported Radical Red 4.1 randomized save to display its calculated shard results. Scaled Species results use the selected milestone pool.</p>
          ) : (
            <>
              {shardRows.map((group, index) => (
                <div className={`rr-shard-strip is-${colors[index]}`} key={group.color}>
                  <div className="rr-shard-strip-label"><span className="rr-shard-gem" /><strong>{labels[index]}</strong></div>
                  <div className="rr-shard-strip-items">
                    {group.results.map((result, i) => result ? (
                      <div className="rr-shard-result" key={`${group.color}-${i}`}><SpeciesSprite speciesId={result.id} name={result.name} size="large" /><span>{result.name}</span></div>
                    ) : <span key={`${group.color}-${i}`} className="rr-shard-missing">N/A</span>)}
                  </div>
                </div>
              ))}
              <div className="rr-shard-strip is-yellow">
                <div className="rr-shard-strip-label"><span className="rr-shard-gem" /><strong>Yellow Shard</strong></div>
                <div className="rr-shard-strip-items">
                  {yellowResults.map((result, i) => result ? (
                    <div className="rr-shard-result" key={`yellow-${i}`}><SpeciesSprite speciesId={result.id} name={result.name} size="large" /><span>{result.name}</span></div>
                  ) : <span key={`yellow-${i}`} className="rr-shard-missing">N/A</span>)}
                </div>
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="rr-game-corner" aria-labelledby="game-corner-title">
          <div className="rr-section-heading"><h2 id="game-corner-title">Game Corner</h2></div>
          {!supported ? <p className="rr-shard-empty">Load and confirm a supported randomized save to calculate Game Corner results.</p> : (
            <div className="rr-game-corner-grid">
              {gameCornerMappings.map((mapping, index) => (
                <div className="rr-game-corner-row" key={`${mapping.originalSpeciesId}-${index}`}>
                  <div className="rr-game-corner-mon">
                    {mapping.originalSpecies && <SpeciesSprite speciesId={mapping.originalSpecies.id} name={mapping.originalSpecies.name} size="small" />}
                    <strong>{mapping.originalSpecies?.name ?? "N/A"}</strong>
                  </div>
                  <ArrowRight size={15} aria-hidden="true" />
                  <div className="rr-game-corner-mon">
                    {mapping.actualSpecies && <SpeciesSprite speciesId={mapping.actualSpecies.id} name={mapping.actualSpecies.name} size="small" />}
                    <strong>{mapping.actualSpecies?.name ?? 'N/A'}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
