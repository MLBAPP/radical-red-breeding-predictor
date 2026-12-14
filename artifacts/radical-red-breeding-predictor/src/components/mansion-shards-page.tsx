import { useMemo, useState } from 'react';
import { ArrowRight, CircleHelp, ExternalLink, Info } from 'lucide-react';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
import {
  getGameCornerMappings,
  runDataCounts,
  shardPools,
  speciesById,
} from '@/lib/run-data';
import SpeciesSprite from '@/components/species-sprite';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import {
  selectRandomizerSpeciesPool,
  type RandomizerMetadata,
} from '@/lib/breeding-engine';

const colorLabels: Record<string, string> = {
  green: 'Grass starter pool',
  blue: 'Water starter pool',
  red: 'Fire starter pool',
};

export default function MansionShardsPage() {
  const { save } = useLoadedSave();
  const [section, setSection] = useState<'shards' | 'game-corner'>('shards');
  const speciesRandomizerOn = isSupportedSave(save);
  const pool = selectRandomizerSpeciesPool(
    randomizerMetadataData as RandomizerMetadata,
  );
  const gameCornerMappings = useMemo(() => {
    if (!speciesRandomizerOn || !save || !pool) return [];
    return getGameCornerMappings(save.analysis.trainerId, pool.pool);
  }, [pool, save, speciesRandomizerOn]);

  return (
    <div className="rr-page">
      <section className="rr-page-intro">
        <div>
          <div className="rr-eyebrow">CELADON MANSION · SHARD VENDOR</div>
          <h1>Shard egg pools.</h1>
          <p>
            Mansion Shards and Game Corner prizes are independent of Day Care
            breeding. Their results are kept in separate subsections.
          </p>
        </div>
        <div className="rr-pool-summary rr-pool-summary-unknown">
          <span>Randomizer result</span>
          <strong>Unverified</strong>
          <small>not inferred from pool_1032</small>
        </div>
      </section>

      <nav className="rr-subnav" aria-label="Mansion Shards tools">
        <button
          type="button"
          className={section === 'shards' ? 'is-active' : ''}
          aria-pressed={section === 'shards'}
          onClick={() => setSection('shards')}
        >
          Mansion Shards
        </button>
        <button
          type="button"
          className={section === 'game-corner' ? 'is-active' : ''}
          aria-pressed={section === 'game-corner'}
          onClick={() => setSection('game-corner')}
        >
          Game Corner
        </button>
      </nav>

      {section === 'shards' ? (
        <>
          <div className="rr-run-notice is-caution">
            <CircleHelp size={18} />
            <span>
              Shard vendor outcomes are separate from the Day Care formula.
              Listed pools are community data; randomized outcomes are not
              predicted.
            </span>
          </div>

          <section className="rr-shard-status" aria-label="Shard mapping status">
            <Info size={17} />
            <div>
              <strong>Randomized shard outcomes are unverified.</strong>
              <p>{shardPools.randomizerMappingNote}</p>
            </div>
          </section>

          <section className="rr-shard-pools" aria-label="Community-listed shard pools">
            {shardPools.pools.map((pool) => (
              <article className="rr-shard-group" key={pool.color}>
                <header className="rr-shard-group-heading">
                  <div className={`rr-shard-mark is-${pool.color}`} aria-hidden="true" />
                  <div>
                    <h2>{pool.label}</h2>
                    <span>{colorLabels[pool.color] ?? 'Listed starter pool'}</span>
                  </div>
                  <span className="rr-result-count">
                    {pool.entries.length} listed options
                  </span>
                </header>
                <div className="rr-species-grid rr-shard-grid" role="list">
                  {pool.entries.map((entry, index) => {
                    const speciesEntry = speciesById.get(entry.speciesId);
                    return (
                      <div
                        className="rr-species-tile rr-shard-tile"
                        key={`${pool.color}-${entry.position}-${index}`}
                        role="listitem"
                      >
                        {speciesEntry && (
                          <SpeciesSprite
                            speciesId={entry.speciesId}
                            name={speciesEntry.name}
                            size="medium"
                          />
                        )}
                        <span className="rr-species-tile-name">
                          {speciesEntry?.name ?? entry.listedName}
                        </span>
                        <span className="rr-species-tile-id">
                          Listed option {entry.position + 1}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </section>

          <section className="rr-shard-group rr-observed-results">
            <div className="rr-shard-group-heading">
              <div className="rr-shard-mark is-red" aria-hidden="true" />
              <div>
                <h2>Observed Red Shard results</h2>
                <span>Observations, not a complete outcome pool</span>
              </div>
            </div>
            <ul>
              {shardPools.observedRedShardResults.map((result) => (
                <li key={result}>{result}</li>
              ))}
            </ul>
            <p className="rr-section-copy">{shardPools.observationVerification}</p>
          </section>

          <section className="rr-shard-group rr-observed-results">
            <div className="rr-shard-group-heading">
              <div className="rr-shard-mark is-yellow" aria-hidden="true" />
              <div>
                <h2>Yellow Shard · Pikachu-form observations</h2>
                <span>Form exchange, not a starter category</span>
              </div>
              <span className="rr-result-count">
                {shardPools.observedPikachuFormOutcomes.length} observations
              </span>
            </div>
            <p className="rr-section-copy">{shardPools.observationVerification}</p>
            <div className="rr-observed-form-list">
              {shardPools.observedPikachuFormOutcomes.map(({ form, result }) => (
                <div className="rr-observed-form-row" key={form}>
                  <span>{form}</span>
                  <ArrowRight size={15} aria-hidden="true" />
                  <strong>{result}</strong>
                </div>
              ))}
            </div>
          </section>

          <footer className="rr-shard-source">
            <div>
              <strong>Source status</strong>
              <p>{shardPools.sourceVerification}</p>
            </div>
            <a
              href={shardPools.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="rr-source-link"
            >
              Open source list
              <ExternalLink size={14} />
            </a>
          </footer>
        </>
      ) : (
        <section className="rr-game-corner" aria-labelledby="game-corner-title">
          <div className="rr-section-heading">
            <div>
              <span className="rr-eyebrow">RUN-SPECIFIC STATIC REWARDS</span>
              <h2 id="game-corner-title">Celadon Game Corner</h2>
            </div>
            <span className="rr-result-count">
              {runDataCounts.gameCornerOffers} listed prizes
            </span>
          </div>
          <p className="rr-section-copy">
            Casino prizes are displayed independently from Mansion Shards. The
            original exchange species is mapped using the loaded save's Trainer
            ID.
          </p>
          {!speciesRandomizerOn ? (
            <div className="rr-empty-state">
              Load a save with the standard species randomizer to calculate the
              Game Corner results.
            </div>
          ) : (
            <div className="rr-game-corner-grid">
              {gameCornerMappings.map((mapping, index) => (
                <div
                  className="rr-game-corner-row"
                  key={`${mapping.originalSpeciesId}-${index}`}
                >
                  <div className="rr-game-corner-mon">
                    {mapping.originalSpecies && (
                      <SpeciesSprite
                        speciesId={mapping.originalSpecies.id}
                        name={mapping.originalSpecies.name}
                        size="small"
                      />
                    )}
                    <span>
                      Casino ({mapping.originalSpecies?.name ?? 'Unknown prize'})
                    </span>
                  </div>
                  <ArrowRight size={15} aria-hidden="true" />
                  <div className="rr-game-corner-mon">
                    {mapping.actualSpecies && (
                      <SpeciesSprite
                        speciesId={mapping.actualSpecies.id}
                        name={mapping.actualSpecies.name}
                        size="small"
                      />
                    )}
                    <strong>{mapping.actualSpecies?.name ?? 'Unknown result'}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <p className="rr-data-note">
        Mansion Shards, Yellow Pikachu-form exchanges, and Game Corner prizes
        remain separate from Day Care breeding.
      </p>
    </div>
  );
}
