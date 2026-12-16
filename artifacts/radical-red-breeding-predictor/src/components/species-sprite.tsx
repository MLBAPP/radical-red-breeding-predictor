import { useState } from 'react';

// Prefer transparent sprites; fall back to the app's local form artwork when a form is not in PokeAPI.
const SPRITE_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';

export default function SpeciesSprite({ speciesId, name, size = 'medium' }: { speciesId: number; name: string; size?: 'small' | 'medium' | 'large' }) {
  const [sourceMode, setSourceMode] = useState<'remote' | 'local' | 'missing'>('remote');
  const source = sourceMode === 'remote' ? `${SPRITE_BASE}/${speciesId}.png` : sourceMode === 'local' ? `${import.meta.env.BASE_URL}sprites/species/${speciesId}.png` : `${SPRITE_BASE}/0.png`;
  return <img className={`rr-pokemon-sprite rr-pokemon-sprite-${size}`} src={source} alt={`${name} sprite`} loading="lazy" decoding="async" onError={() => setSourceMode((mode) => mode === 'remote' ? 'local' : 'missing')} />;
}