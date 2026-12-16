import { useState } from 'react';

const ARTWORK_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
const LOCAL_SPRITE_BASE = '/sprites/species';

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
  const [sourceStage, setSourceStage] = useState(0);
  const source = variant === 'box'
    ? sourceStage === 0 ? `${LOCAL_SPRITE_BASE}/${speciesId}.png` : `${ARTWORK_BASE}/${speciesId}.png`
    : `${ARTWORK_BASE}/${speciesId}.png`;

  return (
    <img
      className={`rr-pokemon-sprite rr-pokemon-sprite-${size} ${variant === 'box' ? 'rr-pokemon-sprite-box' : 'rr-pokemon-sprite-artwork'}`}
      src={source}
      alt={`${name} sprite`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => { if (variant === 'box' && sourceStage === 0) setSourceStage(1); }}
    />
  );
}
