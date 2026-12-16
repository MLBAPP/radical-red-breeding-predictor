import { useEffect, useState } from 'react';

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
  const source = `${SPRITE_BASE}/${speciesId}.png`;
  const [displaySource, setDisplaySource] = useState(source);

  useEffect(() => {
    let active = true;
    setDisplaySource(source);
    const image = new Image();
    image.onload = () => {
      if (!active) return;
      try {
        const width = image.naturalWidth;
        const height = image.naturalHeight;
        if (!width || !height) return;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return;
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, width, height);
        const data = pixels.data;
        const cornerOffsets = [0, (width - 1) * 4, ((height - 1) * width) * 4, ((height * width) - 1) * 4];
        const corners = cornerOffsets.map((offset) => [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]]);
        if (corners.some((corner) => corner[3] < 16)) return;
        const clusters: { rgb: number[]; count: number }[] = [];
        for (const corner of corners) {
          const match = clusters.find((cluster) => Math.hypot(cluster.rgb[0] - corner[0], cluster.rgb[1] - corner[1], cluster.rgb[2] - corner[2]) < 28);
          if (match) match.count += 1;
          else clusters.push({ rgb: corner.slice(0, 3), count: 1 });
        }
        const background = clusters.sort((a, b) => b.count - a.count)[0];
        if (!background || background.count < 2) return;
        const visited = new Uint8Array(width * height);
        const queue = new Int32Array(width * height);
        let head = 0;
        let tail = 0;
        const enqueue = (index: number) => {
          if (index < 0 || index >= width * height || visited[index]) return;
          const offset = index * 4;
          if (data[offset + 3] < 16) { visited[index] = 1; return; }
          const distance = Math.hypot(data[offset] - background.rgb[0], data[offset + 1] - background.rgb[1], data[offset + 2] - background.rgb[2]);
          if (distance > 48) return;
          visited[index] = 1;
          queue[tail++] = index;
        };
        for (let x = 0; x < width; x += 1) { enqueue(x); enqueue((height - 1) * width + x); }
        for (let y = 0; y < height; y += 1) { enqueue(y * width); enqueue(y * width + width - 1); }
        while (head < tail) {
          const index = queue[head++];
          data[index * 4 + 3] = 0;
          const x = index % width;
          const y = Math.floor(index / width);
          if (x > 0) enqueue(index - 1);
          if (x + 1 < width) enqueue(index + 1);
          if (y > 0) enqueue(index - width);
          if (y + 1 < height) enqueue(index + width);
        }
        context.putImageData(pixels, 0, 0);
        const transparentPng = canvas.toDataURL('image/png');
        if (active) setDisplaySource(transparentPng);
      } catch {
        // Keep the original sprite if the browser cannot process this image.
      }
    };
    image.onerror = () => { if (active) setDisplaySource(source); };
    image.src = source;
    return () => { active = false; image.onload = null; image.onerror = null; };
  }, [source]);

  return (
    <img
      className={`rr-pokemon-sprite rr-pokemon-sprite-${size}`}
      src={displaySource}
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
