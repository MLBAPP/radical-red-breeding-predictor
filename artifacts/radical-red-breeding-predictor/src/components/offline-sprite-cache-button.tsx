import { useEffect, useMemo, useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { species } from '@/lib/run-data';
import artworkIds from '@/data/pokemon-artwork-ids.json';
import itemData from '@/data/radical-red-items.json';
import heldItemData from '@/data/held-items.json';

const APP_CACHE = 'rr-tool-v3-app';
const IMAGE_CACHE = 'rr-tool-v3-images';
const OFFICIAL_ARTWORK_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork';
const RR_MINI_BASE = 'https://raw.githubusercontent.com/JonnyGoldApple/RR-Sprites/main';
const RR_SPRITE_BASE = 'https://raw.githubusercontent.com/darkbooker/RadicalRedSprites/main/Sprites';
const ITEM_SPRITE_BASE = 'https://cdn.jsdelivr.net/gh/idoggiebites-oss/radical-red-tracker@main/public/sprites';
const RRDEX_ITEM_BASE = 'https://cdn.jsdelivr.net/gh/JwowSquared/Radical-Red-Pokedex@master/graphics/items';
const POKEAPI_ITEM_BASE = 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items';

const itemAliases: Record<string, string> = {
  abomasnite: 'abomasite', blastoisinite: 'blastoisnite',
  kangaskhanite: 'kangaskanite', houndoominite: 'houndoomnite',
  heavydboots: 'heavydutyboots', leek: 'leekstick',
  cornermask: 'cornerstonemask', hearthmask: 'hearthflamemask',
  wellmask: 'wellspringmask', beedrilite: 'beedrillite',
  bugium: 'buginiumz', mewium: 'mewniumz',
  aloraichium: 'alorichiumz', ultranecrozium: 'necroziumz',
  pikashunium: 'pikaniumz',
};

function slug(name: string) {
  return name.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’'.]/g, '').trim().replace(/[ _]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '');
}

function normalized(name: string) {
  return name.replace(/\[.*?\]/g, '').replace(/\s+x\d+$/i, '')
    .toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
}

function spriteFileName(name: string) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function buildCacheTargets(): string[] {
  const targets = new Set<string>();
  const artworkMap = artworkIds as Record<string, number>;

  // Include the same large artwork and local fallback sources used by detail popups.
  for (const entry of species) {
    const dexNumber = entry.dexNumber ?? entry.id;
    const artworkId = artworkMap[String(entry.id)] ?? dexNumber;
    targets.add(`${OFFICIAL_ARTWORK_BASE}/${artworkId}.png`);
    targets.add(`${import.meta.env.BASE_URL}sprites/species/${entry.id}.png`);
    if (/-|mega|primal|gmax/i.test(entry.name)) {
      targets.add(`${RR_SPRITE_BASE}/${spriteFileName(entry.name)}.png`);
      targets.add(`${RR_MINI_BASE}/${entry.name.toLowerCase().replace(/[^a-z0-9]/g, '')}.png`);
    }
  }

  const itemJson = itemData as {
    overworld: { items: { name: string }[] }[];
    tms: { num: string; move: string }[];
    hms: { num: string; move: string }[];
    megaStones: { name: string }[];
    zCrystals: { name: string }[];
    spriteIds?: Record<string, number>;
  };
  const heldRecords = (heldItemData as { records: { itemName: string }[] }).records;
  const itemNames = new Set<string>();
  itemJson.overworld.forEach((area) => area.items.forEach((item) => itemNames.add(item.name)));
  itemJson.tms.forEach((item) => itemNames.add(`TM ${item.num} - ${item.move}`));
  itemJson.hms.forEach((item) => itemNames.add(`HM ${item.num} - ${item.move}`));
  itemJson.megaStones.forEach((item) => itemNames.add(item.name));
  itemJson.zCrystals.forEach((item) => itemNames.add(item.name));
  heldRecords.forEach((item) => itemNames.add(item.itemName));

  const spriteIds = itemJson.spriteIds ?? {};
  for (const name of itemNames) {
    const keyName = normalized(name);
    const tmHm = name.trim().match(/^(TM|HM)\\s*0*(\\d+)/i);
    let itemId: number | undefined;
    if (tmHm) {
      itemId = spriteIds[tmHm[1].toLowerCase() + tmHm[2].padStart(2, '0')];
    } else {
      const key = itemAliases[keyName] ?? keyName;
      itemId = spriteIds[key] ?? spriteIds[key + 'z'];
      if (itemId === undefined && keyName.endsWith('z')) {
        const withoutZ = keyName.slice(0, -1);
        itemId = spriteIds[itemAliases[withoutZ] ?? withoutZ];
      }
    }
    const itemSlug = slug(name.replace(/\[.*?\]/g, '').replace(/\s+x\d+$/i, ''));
    if (itemId !== undefined) {
      targets.add(`${ITEM_SPRITE_BASE}/items/${itemId}.png`);
      targets.add(`${RRDEX_ITEM_BASE}/${itemId}.png`);
    }
    if (itemSlug) {
      targets.add(`${ITEM_SPRITE_BASE}/items-name/${itemSlug}.png`);
      targets.add(`${POKEAPI_ITEM_BASE}/${itemSlug}.png`);
    }
  }

  return [...targets];
}

export default function OfflineSpriteCacheButton() {
  const [available, setAvailable] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [status, setStatus] = useState('');
  const targets = useMemo(buildCacheTargets, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const updateAvailability = () => setAvailable(Boolean(navigator.serviceWorker.controller));
    updateAvailability();
    navigator.serviceWorker.addEventListener('controllerchange', updateAvailability);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', updateAvailability);
  }, []);

  async function cacheArtwork() {
    setStatus('');
    const appCache = await caches.open(APP_CACHE);
    const imageCache = await caches.open(IMAGE_CACHE);
    let done = 0;
    let failed = 0;
    let nextIndex = 0;
    setProgress({ done, total: targets.length });
    setStatus('Checking saved artwork. You can safely run this again to resume.');

    const worker = async () => {
      while (nextIndex < targets.length) {
        const url = targets[nextIndex++];
        const external = new URL(url, window.location.href).origin !== window.location.origin;
        const cache = external ? imageCache : appCache;
        try {
          const cached = await cache.match(url);
          if (!cached) {
            const request = external
              ? new Request(url, { method: 'GET', mode: 'no-cors', credentials: 'omit' })
              : new Request(url, { method: 'GET' });
            const response = await fetch(request);
            if (!response.ok && response.type !== 'opaque') throw new Error('Download failed');
            await cache.put(request, response.clone());
          }
        } catch {
          failed += 1;
        } finally {
          done += 1;
          if (done % 8 === 0 || done === targets.length) {
            setProgress({ done, total: targets.length });
          }
        }
      }
    };

    await Promise.all(Array.from({ length: 4 }, () => worker()));
    setProgress(null);
    setStatus(
      failed === 0
        ? `All ${targets.length.toLocaleString()} artwork files are ready for offline use.`
        : `Finished: ${(targets.length - failed).toLocaleString()} saved; ${failed.toLocaleString()} unavailable. Run again later to retry missing files.`,
    );
  }

  if (!available) return null;

  return (
    <div className="rr-offline-cache-control">
      <button
        className="rr-offline-cache-button"
        type="button"
        onClick={() => void cacheArtwork()}
        disabled={progress !== null}
      >
        {progress === null ? <Download size={15} /> : <LoaderCircle size={15} className="rr-spin" />}
        <span>
          {progress === null
            ? 'Prepare offline images'
            : `${progress.done.toLocaleString()}/${progress.total.toLocaleString()}`}
        </span>
      </button>
      {progress && (
        <span className="rr-offline-cache-status" role="status">
          Downloading artwork for offline use… {Math.round((progress.done / progress.total) * 100)}%
        </span>
      )}
      {!progress && status && (
        <span className="rr-offline-cache-status" role="status">{status}</span>
      )}
    </div>
  );
}
