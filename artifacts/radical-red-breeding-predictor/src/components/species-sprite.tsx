import { useEffect, useState } from 'react';
import { speciesById } from '@/lib/run-data';
import artworkIds from '@/data/pokemon-artwork-ids.json';

const OFFICIAL_ARTWORK_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork';
const RR_MINI_BASE = 'https://raw.githubusercontent.com/JonnyGoldApple/RR-Sprites/main';
const RR_SPRITE_BASE = 'https://raw.githubusercontent.com/darkbooker/RadicalRedSprites/main/Sprites';
const LOCAL_SPRITE_BASE = '/sprites/species';

function spriteSlug(name: string) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function spriteFileName(name: string) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export default function SpeciesSprite({
  speciesId,
  name,
  size = 'medium',
  variant = 'artwork',
}: {
  speciesId: number;
  name: string;
  size?: 'small' | 'medium' | 'large';
  variant?: 'box' | 'artwork';
}) {
  const nationalDexNumber = speciesById.get(speciesId)?.dexNumber ?? speciesId;
  const isAlternateForm = /-|mega|primal|gmax/i.test(name);
  const baseFormSlug = name.includes('-') ? spriteSlug(name.split('-')[0]) : '';
  const boxSources = [
    `${RR_MINI_BASE}/${spriteSlug(name)}.png`,
    `${RR_SPRITE_BASE}/${spriteFileName(name)}.png`,
    ...(baseFormSlug ? [`${RR_MINI_BASE}/${baseFormSlug}.png`] : []),
    `${OFFICIAL_ARTWORK_BASE}/${nationalDexNumber}.png`,
    `${LOCAL_SPRITE_BASE}/0.png`,
  ];
  const formArtworkId = (artworkIds as Record<string, number>)[String(speciesId)];
  const baseArtwork = `${OFFICIAL_ARTWORK_BASE}/${nationalDexNumber}.png`;
  const artworkSources = [
    ...(formArtworkId ? [`${OFFICIAL_ARTWORK_BASE}/${formArtworkId}.png`] : []),
    // Unmapped Radical Red forms (including custom Mega forms) use the clean,
    // high-resolution base artwork before any pixel-art fallback.
    ...(isAlternateForm ? [
      baseArtwork,
      `${RR_SPRITE_BASE}/${spriteFileName(name)}.png`,
      `${RR_MINI_BASE}/${spriteSlug(name)}.png`,
    ] : []),
    ...(!formArtworkId && !isAlternateForm ? [baseArtwork] : []),
    `${LOCAL_SPRITE_BASE}/${speciesId}.png`,
    `${LOCAL_SPRITE_BASE}/0.png`,
  ];
  const [sourceStage, setSourceStage] = useState(0);

  useEffect(() => {
    setSourceStage(0);
  }, [speciesId, name, variant]);

  const sources = variant === 'box' ? boxSources : artworkSources;
  const source = sources[Math.min(sourceStage, sources.length - 1)];
  const isOfficialArtwork = source.startsWith(OFFICIAL_ARTWORK_BASE);

  return (
    <img
      className={`rr-pokemon-sprite rr-pokemon-sprite-${size} ${variant === 'box' ? 'rr-pokemon-sprite-box' : 'rr-pokemon-sprite-artwork'} ${isOfficialArtwork ? 'is-official-artwork' : 'is-pixel-sprite'}`}
      src={source}
      alt={`${name} sprite`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        setSourceStage((stage) => Math.min(stage + 1, sources.length - 1));
      }}
    />
  );
}
