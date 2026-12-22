import { useLocation, Link } from 'wouter';
import { AlertCircle, ClipboardList, Egg, FileUp, Gem, Menu, ShoppingBag, Settings, ShieldCheck, X } from 'lucide-react';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
import { detectScaledSpeciesState } from '@/lib/scaled-species';
import { useState } from 'react';

const tabs = [
  { href: '/', label: 'Breeding', Icon: Egg },
  { href: '/held-items', label: 'Items', Icon: ShoppingBag },
  { href: '/mansion-shards', label: 'Mansion Shards', Icon: Gem },
  { href: '/nuzlocke', label: 'Nuzlocke', Icon: ClipboardList },
  { href: '/team-check', label: 'Team Check', Icon: ShieldCheck },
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
  const [navigationOpen, setNavigationOpen] = useState(false);
  const {
    save,
    uploading,
    uploadError,
    openSavePicker,
  } = useLoadedSave();
  const scaledState = detectScaledSpeciesState(Boolean(save?.analysis.flags.scaledSpeciesRandomizer), save?.analysis.scaledSpeciesEventFlags);
  const supported = Boolean(save?.versionConfirmed && (scaledState.enabled ? scaledState.status === 'deterministic-pool' : isSupportedSave(save)));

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

        <div className="rr-header-actions">
          <div className="rr-header-menu-wrap">
            <button type="button" className="rr-header-menu-button" aria-label={navigationOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={navigationOpen} onClick={() => setNavigationOpen((open) => !open)}>
              {navigationOpen ? <X size={21}/> : <Menu size={22}/>}
            </button>
            {navigationOpen && <nav className="rr-header-menu" aria-label="Main navigation">
              {tabs.map((tab) => <Link key={tab.href} href={tab.href} className={`rr-header-menu-link${location === tab.href ? ' is-active' : ''}`} aria-current={location === tab.href ? 'page' : undefined} onClick={() => setNavigationOpen(false)}>
                <tab.Icon size={18} strokeWidth={2.2} aria-hidden="true"/><span>{tab.label}</span>
              </Link>)}
            </nav>}
          </div>
          <div className="rr-save-control">
          <button
            className="rr-upload-button"
            type="button"
            onClick={openSavePicker}
            disabled={uploading}
          >
            <FileUp size={16} />
            <span>{save ? (save.analysis.playerName || 'Loaded save') : 'Upload save'}</span>
          </button>
          <Link
            href="/settings"
            className="rr-settings-gear"
            aria-label="Settings"
            title="Settings"
            aria-current={location === '/settings' ? 'page' : undefined}
          ><Settings size={19} /></Link>
          </div>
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
    </header>
  );
}
