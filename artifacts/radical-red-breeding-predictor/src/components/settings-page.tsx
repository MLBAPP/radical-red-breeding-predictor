import { useLoadedSave, isSupportedSave } from '@/contexts/save-context';
import OfflineSpriteCacheButton from '@/components/offline-sprite-cache-button';

export default function SettingsPage() {
  const { save, catalogMode, setCatalogMode } = useLoadedSave();
  if (!save) return <div className="rr-page"><h1>Settings</h1><p>Load a save to access catalog settings.</p></div>;
  return <div className="rr-page rr-settings-page">
    <div className="rr-eyebrow">APP PREFERENCES</div>
    <h1>Settings</h1>
    <section className="rr-listing-section rr-offline-settings-section">
      <h2>Offline images</h2>
      <p>Save Pokémon and item artwork on this device so images are available when you are offline. Keep this page open until the download finishes.</p>
      <OfflineSpriteCacheButton />
    </section>
    <section className="rr-listing-section">
      <h2>Pokémon and held-item catalog</h2>
      <p>Choose which species and their held-item records are displayed throughout the app.</p>
      <label className="rr-setting-choice"><input type="radio" name="catalogMode" checked={catalogMode === 'all'} onChange={() => setCatalogMode('all')} /><span><strong>All</strong><small>Show every species and every held-item record available in the bundled data.</small></span></label>
      <label className="rr-setting-choice"><input type="radio" name="catalogMode" checked={catalogMode === 'in-game'} onChange={() => setCatalogMode('in-game')} /><span><strong>In-game only</strong><small>Limit species and held-item results to the selected Radical Red randomizer pool.</small></span></label>
      <p className="rr-data-note">{isSupportedSave(save) ? 'Your Radical Red 4.1 save is confirmed.' : 'Confirm your Radical Red 4.1 save in the header to enable run-specific calculations.'}</p>
    </section>
  </div>;
}