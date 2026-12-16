import { useState } from 'react';

const ARTWORK_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
const RR_SPRITE_BASE = 'https://raw.githubusercontent.com/sangvo1991/Radical-Red-Pokedex/586393ab3f1eb6356aaac61f563f6e1ac17131ce/graphics/frontspr';

function radicalRedSpriteName(speciesId: number, name: string) {
  const parts = name.split('-');
  const baseName = parts[0].replace(/[^a-zA-Z0-9]/g, '');
  const form = parts.slice(1).join('-').toLowerCase();
  const formSuffix = form === 'alola' ? 'A'
    : form === 'galar' ? 'G'
    : form === 'hisui' || form === 'hisuian' ? 'H'
    : form === 'paldea' ? 'P'
    : parts.length > 1 ? parts.slice(1).join('').replace(/[^a-zA-Z0-9]/g, '')
    : '';
  return `${RR_SPRITE_BASE}/gFrontSprite${String(speciesId).padStart(3, '0')}${baseName}${formSuffix}.png`;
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
  const [failed, setFailed] = useState(false);
  const source = variant === 'box'
    ? radicalRedSpriteName(speciesId, name)
    : `${ARTWORK_BASE}/${speciesId}.png`;

  return (
    <img
      className={`rr-pokemon-sprite rr-pokemon-sprite-${size} ${variant === 'box' ? 'rr-pokemon-sprite-box' : 'rr-pokemon-sprite-artwork'}`}
      src={failed ? `${RR_SPRITE_BASE}/gFrontSprite000None.png` : source}
      alt={`${name} sprite`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
