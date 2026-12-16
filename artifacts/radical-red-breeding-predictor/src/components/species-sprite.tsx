import { useEffect, useState } from 'react';
import { speciesById } from '@/lib/run-data';

const ARTWORK_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
const RR_MINI_BASE = 'https://raw.githubusercontent.com/JonnyGoldApple/RR-Sprites/main';
const RR_SPRITE_BASE = 'https://raw.githubusercontent.com/darkbooker/RadicalRedSprites/main/Sprites';
const LOCAL_SPRITE_BASE = '/sprites/species';

function spriteSlug(name: string) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function spriteFileName(name: string) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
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
  const baseFormSlug = name.includes('-') ? spriteSlug(name.split('-')[0]) : '';
  const [sourceStage, setSourceStage] = useState(variant === 'box' ? 0 : 1);

  useEffect(() => {
    setSourceStage(variant === 'box' ? 0 : 1);
  }, [speciesId, name, variant]);

  const source = variant === 'box'
    ? sourceStage === 0
      ? `${RR_MINI_BASE}/${spriteSlug(name)}.png`
      : sourceStage === 1
        ? `${RR_SPRITE_BASE}/${spriteFileName(name)}.png`
        : sourceStage === 2 && baseFormSlug
          ? `${RR_MINI_BASE}/${baseFormSlug}.png`
          : sourceStage <= 3
            ? `${ARTWORK_BASE}/${nationalDexNumber}.png`
            : `${LOCAL_SPRITE_BASE}/0.png`
    : sourceStage === 1
      ? `${ARTWORK_BASE}/${speciesId}.png`
      : `${LOCAL_SPRITE_BASE}/0.png`;

  const lastStage = variant === 'box' ? 4 : 2;

  return (
    <img
      className={`rr-pokemon-sprite rr-pokemon-sprite-${size} ${variant === 'box' ? 'rr-pokemon-sprite-box' : 'rr-pokemon-sprite-artwork'}`}
      src={source}
      alt={`${name} sprite`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        setSourceStage((stage) => Math.min(stage + 1, lastStage));
      }}
    />
  );
}
