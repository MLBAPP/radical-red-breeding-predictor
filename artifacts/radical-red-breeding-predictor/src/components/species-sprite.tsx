const SPRITE_BASE =
  'https://raw.githubusercontent.com/sangvo1991/Radical-Red-Pokedex/586393ab3f1eb6356aaac61f563f6e1ac17131ce/graphics/species/front';

export default function SpeciesSprite({
  speciesId,
  name,
  size = 'medium',
}: {
  speciesId: number;
  name: string;
  size?: 'small' | 'medium' | 'large';
}) {
  return (
    <img
      className={`rr-pokemon-sprite rr-pokemon-sprite-${size}`}
      src={`${SPRITE_BASE}/${speciesId}.png`}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      aria-label={`${name} sprite`}
    />
  );
}
