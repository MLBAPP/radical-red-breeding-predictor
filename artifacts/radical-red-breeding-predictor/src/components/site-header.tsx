import { useLocation, Link } from 'wouter';
import { AlertCircle, Check, FileUp, LoaderCircle } from 'lucide-react';
import { useLoadedSave } from '@/contexts/save-context';

const tabs = [
  { href: '/', label: 'Breeding' },
  { href: '/held-items', label: 'Held Items' },
  { href: '/mansion-shards', label: 'Mansion Shards' },
];

function getRunLabel(
  speciesRandomizer: boolean,
  scaledSpeciesRandomizer: boolean,
) {
  if (scaledSpeciesRandomizer) return 'Scaled randomizer · unsupported';
  if (!speciesRandomizer) return 'Species randomizer off';
  return 'Run save loaded';
}

export default function SiteHeader() {
  const [location] = useLocation();
  const { save, uploading, uploadError, openSavePicker } = useLoadedSave();
  const runLabel = save
    ? getRunLabel(
        save.analysis.flags.speciesRandomizer,
        save.analysis.flags.scaledSpeciesRandomizer,
      )
    : 'No save loaded';
  const supported = Boolean(
    save?.analysis.flags.speciesRandomizer &&
      !save.analysis.flags.scaledSpeciesRandomizer,
  );

  return (
    <header className="rr-header">
      <div className="rr-header-inner">
        <Link href="/" className="rr-brand" aria-label="Radical Red Egg Map home">
          <span className="rr-brand-mark">RR</span>
          <span className="rr-brand-copy">
            <strong>EGG MAP</strong>
            <small>Radical Red 4.1</small>
          </span>
        </Link>

        <nav className="rr-nav" aria-label="Main navigation">
          {tabs.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              className={`rr-nav-link${location === tab.href ? ' is-active' : ''}`}
              aria-current={location === tab.href ? 'page' : undefined}
            >
              {tab.label}
            </Link>
          ))}
        </nav>

        <div className="rr-save-control">
          <div className={`rr-save-state${supported ? ' is-ready' : ''}`}>
            <span className="rr-save-state-icon" aria-hidden="true">
              {uploading ? (
                <LoaderCircle size={15} className="rr-spin" />
              ) : save ? (
                supported ? (
                  <Check size={15} />
                ) : (
                  <AlertCircle size={15} />
                )
              ) : (
                <AlertCircle size={15} />
              )}
            </span>
            <span>{uploading ? 'Reading save locally…' : runLabel}</span>
          </div>
          <button
            className="rr-upload-button"
            type="button"
            onClick={openSavePicker}
            disabled={uploading}
          >
            <FileUp size={16} />
            <span>{save ? 'Replace save' : 'Load save'}</span>
          </button>
        </div>
      </div>
      {uploadError && (
        <div className="rr-upload-error" role="alert">
          <AlertCircle size={16} />
          <span>
            {uploadError}{' '}
            {save
              ? 'Your previously loaded save is still active.'
              : 'No valid save is loaded.'}
          </span>
        </div>
      )}
    </header>
  );
}
