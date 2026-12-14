const SPRITE_BASE = `${import.meta.env.BASE_URL}sprites/species`;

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
      onError={(event) => {
        event.currentTarget.onerror = null;
        event.currentTarget.src = `${SPRITE_BASE}/0.png`;
      }}
    />
  );
}
