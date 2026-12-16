import { useMemo, useState } from 'react';
import { ArrowRight, CircleHelp, ExternalLink } from 'lucide-react';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
import {
  getGameCornerMappings,
  runDataCounts,
  shardPools,
  species,
  speciesById,
} from '@/lib/run-data';
import SpeciesSprite from '@/components/species-sprite';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import {
  mapSpeciesFromRandomizerPool,
  selectRandomizerSpeciesPool,
  type RandomizerMetadata,
} from '@/lib/breeding-engine';

const colorLabels: Record<string, string> = {
  green: 'Grass starter eggs',
  blue: 'Water starter eggs',
  red: 'Fire starter eggs',
};

export default function MansionShardsPage() {
  const { save } = useLoadedSave();
  const [section, setSection] = useState<'shards' | 'game-corner'>('shards');
  const speciesRandomizerOn = isSupportedSave(save);
  const selected = selectRandomizerSpeciesPool(
    randomizerMetadataData as RandomizerMetadata,
  );
  const pool = selected?.pool ?? null;

  // Red/Blue/Green shard rewards are eggs: the game's species mapping is
  // applied to the listed starter, then applied again to the stored egg species.
  const shardResults = useMemo(() => {
    if (!speciesRandomizerOn || !save || !pool) return [];
    return shardPools.pools.map((group) => ({
      ...group,
      results: group.entries.map((entry) => {
        const intermediateId = mapSpeciesFromRandomizerPool(
          entry.speciesId,
          save.analysis.trainerId,
          pool,
        );
        const resultId = mapSpeciesFromRandomizerPool(
          intermediateId,
          save.analysis.trainerId,
          pool,
        );
        return {
          ...entry,
          intermediate: speciesById.get(intermediateId) ?? null,
          result: speciesById.get(resultId) ?? null,
        };
      }),
    }));
  }, [pool, save, speciesRandomizerOn]);

  // Yellow Shards exchange Pikachu costume forms directly, so only one
  // species mapping is applied (not the two-step egg mapping).
  const yellowResults = useMemo(() => {
    if (!speciesRandomizerOn || !save || !pool) return [];
    return species
      .filter((entry) => entry.name.startsWith('Pikachu-'))
      .sort((a, b) => a.id - b.id)
      .map((form) => ({
        form,
        result:
          speciesById.get(
            mapSpeciesFromRandomizerPool(
              form.id,
              save.analysis.trainerId,
              pool,
            ),
          ) ?? null,
      }));
  }, [pool, save, speciesRandomizerOn]);

  const gameCornerMappings = useMemo(() => {
    if (!speciesRandomizerOn || !save || !pool) return [];
    return getGameCornerMappings(save.analysis.trainerId, pool);
  }, [pool, save, speciesRandomizerOn]);

  return (
    <div className="rr-page">
      <section className="rr-page-intro">
        <div>
          <div className="rr-eyebrow">CELADON MANSION · SHARD VENDOR</div>
          <h1>Shard egg results.</h1>
          <p>
            Red, Blue, and Green Shards use the two-step egg mapping. Yellow
            Shards exchange Pikachu costume forms using one direct mapping.
          </p>
        </div>
        <div className="rr-pool-summary">
          <span>Randomizer pool</span>
          <strong>{pool?.count.toLocaleString() ?? '—'}</strong>
          <small>{selected?.key ?? 'Pool unavailable'}</small>
          <small>Ordered slots; duplicates preserved</small>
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
          {!speciesRandomizerOn ? (
            <div className="rr-run-notice is-caution">
              <CircleHelp size={18} />
              <span>
                Load a supported Radical Red 4.1 save with the standard species
                randomizer enabled to calculate the shard results for its
                Trainer ID.
              </span>
            </div>
          ) : (
            <div className="rr-run-notice is-ready">
              <CircleHelp size={18} />
              <span>
                Calculated from this save's Trainer ID using pool {selected?.key}.
                Red, Blue, and Green apply the mapping twice; Yellow applies it
                once. These are separate from Day Care breeding.
              </span>
            </div>
          )}

          {shardResults.map((group) => (
            <section className="rr-shard-group" key={group.color}>
              <header className="rr-shard-group-heading">
                <div className={`rr-shard-mark is-${group.color}`} aria-hidden="true" />
                <div>
                  <h2>{group.label}</h2>
                  <span>{colorLabels[group.color] ?? 'Listed egg options'}</span>
                </div>
                <span className="rr-result-count">
                  {group.entries.length} results
                </span>
              </header>
              <div className="rr-species-grid rr-shard-grid" role="list">
                {group.results.map((entry, index) => (
                  <div
                    className="rr-species-tile rr-shard-tile"
                    key={`${group.color}-${entry.position}-${index}`}
                    role="listitem"
                  >
                    <span className="rr-species-tile-id">Egg option {entry.position + 1}</span>
                    <span className="rr-shard-source-name">{entry.listedName}</span>
                    {entry.result ? (
                      <>
                        <SpeciesSprite
                          speciesId={entry.result.id}
                          name={entry.result.name}
                          size="medium"
                        />
                        <strong className="rr-species-tile-name">{entry.result.name}</strong>
                        <span className="rr-species-tile-id">
                          {entry.intermediate?.name
                            ? `Egg species: ${entry.intermediate.name}`
                            : 'Mapped egg result'}
                        </span>
                        <span className="rr-availability is-available">OBTAINABLE RESULT</span>
                      </>
                    ) : (
                      <span className="rr-availability is-missing">NOT AVAILABLE · DATA MISSING</span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}

          <section className="rr-shard-group rr-observed-results">
            <div className="rr-shard-group-heading">
              <div className="rr-shard-mark is-yellow" aria-hidden="true" />
              <div>
                <h2>Yellow Shard · Pikachu costume exchanges</h2>
                <span>One direct species mapping per costume form</span>
              </div>
              <span className="rr-result-count">{yellowResults.length} forms</span>
            </div>
            <div className="rr-observed-form-list">
              {yellowResults.map(({ form, result }) => (
                <div className="rr-observed-form-row" key={form.id}>
                  <span>{form.name.replace('Pikachu-', '')}</span>
                  <ArrowRight size={15} aria-hidden="true" />
                  {result ? (
                    <span className="rr-shard-result-with-sprite">
                      <SpeciesSprite speciesId={result.id} name={result.name} size="small" />
                      <strong>{result.name}</strong>
                    </span>
                  ) : (
                    <strong>NOT AVAILABLE</strong>
                  )}
                </div>
              ))}
            </div>
          </section>

          <footer className="rr-shard-source">
            <div>
              <strong>Source list</strong>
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
        Shard eggs, Yellow Pikachu-form exchanges, Game Corner prizes, and Day
        Care breeding use their own game-specific mapping steps.
      </p>
    </div>
  );
}
