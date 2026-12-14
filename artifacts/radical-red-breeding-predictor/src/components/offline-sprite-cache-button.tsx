import { useEffect, useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';

const SPRITE_BASE =
  `${import.meta.env.BASE_URL}sprites/species`;
const speciesIds = Array.from({ length: 1376 }, (_, speciesId) => speciesId);

export default function OfflineSpriteCacheButton() {
  const [available, setAvailable] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const updateAvailability = () =>
      setAvailable(Boolean(navigator.serviceWorker.controller));
    updateAvailability();
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      updateAvailability,
    );
    return () =>
      navigator.serviceWorker.removeEventListener(
        'controllerchange',
        updateAvailability,
      );
  }, []);

  async function cacheSprites() {
    setProgress(0);
    setStatus('Preparing sprites for offline use…');
    let completed = 0;
    let failed = 0;
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < speciesIds.length) {
        const speciesId = speciesIds[nextIndex];
        nextIndex += 1;
        try {
          const response = await fetch(`${SPRITE_BASE}/${speciesId}.png`);
          if (!response.ok) throw new Error('Sprite unavailable');
        } catch {
          failed += 1;
        } finally {
          completed += 1;
          setProgress(completed);
        }
      }
    };

    await Promise.all(Array.from({ length: 6 }, () => worker()));
    setProgress(null);
    setStatus(
      failed === 0
        ? `${completed} sprites are ready for offline use.`
        : `${completed - failed} sprites cached; ${failed} could not be downloaded.`,
    );
  }

  if (!available) return null;

  return (
    <div className="rr-offline-cache-control">
      <button
        className="rr-offline-cache-button"
        type="button"
        onClick={() => void cacheSprites()}
        disabled={progress !== null}
      >
        {progress === null ? (
          <Download size={15} />
        ) : (
          <LoaderCircle size={15} className="rr-spin" />
        )}
        <span>
          {progress === null
            ? 'Cache sprites'
            : `${progress}/${speciesIds.length}`}
        </span>
      </button>
      {status && (
        <span className="rr-offline-cache-status" role="status">
          {status}
        </span>
      )}
    </div>
  );
}
