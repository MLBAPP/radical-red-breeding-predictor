import { useLocation, Link } from 'wouter';
import { AlertCircle, Check, ClipboardList, Egg, FileUp, Gem, LoaderCircle, ShoppingBag, Settings, ShieldCheck } from 'lucide-react';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
import { detectScaledSpeciesState } from '@/lib/scaled-species';

const tabs = [
  { href: '/', label: 'Breeding', Icon: Egg },
  { href: '/held-items', label: 'Items', Icon: ShoppingBag },
  { href: '/mansion-shards', label: 'Mansion Shards', Icon: Gem },
  { href: '/nuzlocke', label: 'Nuzlocke', Icon: ClipboardList },\n  { href: '/team-check', label: 'Team Check', Icon: ShieldCheck },
];

function getRunLabel(
  speciesRandomizer: boolean,
  scaledSpeciesRandomizer: boolean,
  versionConfirmed: boolean,
) {
  if (scaledSpeciesRandomizer) return 'Scaled randomizer · unsupported';
  if (!speciesRandomizer) return 'Species randomizer off';
  return versionConfirmed ? 'RR 4.1 Profile Ready' : 'Confirm RR 4.1 Profile';
}

export default function SiteHeader() {
  const [location] = useLocation();
  const {
    save,
    uploading,
    uploadError,
    openSavePicker,
      confirmGameVersion,
  } = useLoadedSave();
  const scaledState = detectScaledSpeciesState(Boolean(save?.analysis.flags.scaledSpeciesRandomizer), save?.analysis.scaledSpeciesEventFlags);
  const runLabel = save
    ? (scaledState.enabled ? `Scaled Species · ${scaledState.checkpoint}` : getRunLabel(
        save.analysis.flags.speciesRandomizer,
        save.analysis.flags.scaledSpeciesRandomizer,
        save.versionConfirmed,
      ))
    : 'No save loaded';
  const supported = Boolean(save?.versionConfirmed && (scaledState.enabled ? scaledState.status === 'deterministic-pool' : isSupportedSave(save)));
  const flags = save?.analysis.flags;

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
              <tab.Icon size={19} strokeWidth={2.2} aria-hidden="true" />
              <span>{tab.label}</span>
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
          {save && (
            <div className="rr-save-details">
              <span>Trainer ID {save.analysis.trainerId >>> 0}</span>
              <span>
                {flags?.hardcore ? 'Hardcore' : 'Standard'} ·{' '}
                {flags?.restricted ? 'Restricted' : 'Unrestricted'}
              </span>
              <span>
                Species {flags?.speciesRandomizer ? 'on' : 'off'} · Scaled{' '}
                {flags?.scaledSpeciesRandomizer ? 'on' : 'off'}
              </span>
              {scaledState.enabled && <span>{scaledState.checkpoint} · {scaledState.pool ? `pool ${scaledState.pool.count}` : scaledState.status === 'special-nondeterministic' ? "can't predict" : 'pool N/A'}</span>}
              <span>
                Abilities {flags?.abilityRandomizer ? 'randomized' : 'standard'} ·
                Learnsets {flags?.learnsetRandomizer ? 'randomized' : 'standard'}
              </span>
            </div>
          )}
          <button
            className="rr-upload-button"
            type="button"
            onClick={openSavePicker}
            disabled={uploading}
          >
            <FileUp size={16} />
            <span>{save ? 'Replace save' : 'Load save'}</span>
          </button>
          {save && <Link
            href="/settings"
            className="rr-settings-gear"
            aria-label="Settings"
            title="Settings"
            aria-current={location === '/settings' ? 'page' : undefined}
          ><Settings size={19} /></Link>}
        </div>
      </div>
      {uploadError && location === '/' && (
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
      {save && !save.versionConfirmed && (
        <div className="rr-save-information" role="status">
          <span>
            {save.fileName} · {(save.size / 1024).toFixed(0)} KB ·{' '}
            {save.analysis.detectedSaveLayout} · {save.analysis.sectorCount}{' '}
            sectors
          </span>
          <label>
            <input
              type="checkbox"
              checked={save.versionConfirmed}
              onChange={(event) =>
                confirmGameVersion(event.currentTarget.checked)
              }
            />
            I confirm this is a Radical Red 4.1 save
          </label>
          <span>
            {save.analysis.flags.scaledSpeciesRandomizer
              ? `Scaled Species detected · ${scaledState.checkpoint} · ${scaledState.pool ? scaledState.pool.count + ' pool slots' : scaledState.status === 'special-nondeterministic' ? "can't predict" : 'pool not selected'} · mapping ${scaledState.pool ? 'EMPIRICALLY VERIFIED for tested checkpoints' : 'NOT VERIFIED'}.`
              : !save.analysis.flags.speciesRandomizer
                ? 'Unsupported: the standard species randomizer is disabled.'
                : !save.versionConfirmed
                  ? 'Confirm the game version before using the supported species-randomizer profile.'
                  : 'Supported profile: standard species randomizer enabled, scaled randomizer disabled.'}
          </span>
        </div>
      )}
    </header>
  );
}
