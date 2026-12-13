import { CircleHelp, ExternalLink, Info } from 'lucide-react';
import { useLoadedSave } from '@/contexts/save-context';
import { shardPools, speciesById } from '@/lib/run-data';
import SpeciesSprite from '@/components/species-sprite';

const colorLabels: Record<string, string> = {
  green: 'Grass starter pool',
  blue: 'Water starter pool',
  red: 'Fire starter pool',
};

export default function MansionShardsPage() {
  const { save } = useLoadedSave();
  const speciesRandomizerOn = Boolean(
    save?.analysis.flags.speciesRandomizer &&
      !save.analysis.flags.scaledSpeciesRandomizer,
  );

  return (
    <div className="rr-page">
      <section className="rr-page-intro">
        <div>
          <div className="rr-eyebrow">CELADON MANSION · SHARD VENDOR</div>
          <h1>Shard egg pools.</h1>
          <p>
            The listed starter options are separate from ordinary Day Care
            breeding. This page keeps the vendor lists distinct and does not
            project them through the Day Care formula.
          </p>
        </div>
        <div className="rr-pool-summary rr-pool-summary-unknown">
          <span>Randomizer result</span>
          <strong>Unverified</strong>
          <small>not inferred from pool_1032</small>
        </div>
      </section>

      <div className="rr-run-notice is-caution">
        <CircleHelp size={18} />
        <span>
          {speciesRandomizerOn
            ? 'Your save is loaded, but the shard vendor’s species-randomizer behavior has not been verified. No actual hatch prediction is shown.'
            : 'Load a save for run context. The shard vendor’s species-randomizer behavior still needs separate verification.'}
        </span>
      </div>

      <section className="rr-shard-status" aria-label="Shard mapping status">
        <Info size={17} />
        <div>
          <strong>Actual randomized rewards are not calculated yet.</strong>
          <p>
            The species pool used for normal randomized encounters is not
            evidence of the Mansion vendor’s reward pools or mapping steps.
            Showing a guessed result here would be misleading.
          </p>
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

      <p className="rr-data-note">
        The vendor list is a community reference, not an in-game verified
        randomized result table. Duplicate listed options would remain separate
        rows if present in the source.
      </p>
    </div>
  );
}
