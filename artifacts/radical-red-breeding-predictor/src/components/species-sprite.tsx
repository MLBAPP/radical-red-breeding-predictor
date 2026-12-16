import { useState } from 'react';

// Transparent Pokémon PNGs from the public PokeAPI sprite collection.
const SPRITE_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';

export default function SpeciesSprite({ speciesId, name, size = 'medium' }: { speciesId: number; name: string; size?: 'small' | 'medium' | 'large' }) {
  const [failed, setFailed] = useState(false);
  const source = failed ? `${SPRITE_BASE}/0.png` : `${SPRITE_BASE}/${speciesId}.png`;
  return <img className={`rr-pokemon-sprite rr-pokemon-sprite-${size}`} src={source} alt={`${name} sprite`} loading="lazy" decoding="async" onError={() => setSourceMode((mode) => mode === 'remote' ? 'local' : 'missing')} />;
}