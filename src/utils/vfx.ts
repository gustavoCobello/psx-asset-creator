export type Effect = 'ripple' | 'aurora' | 'mist' | 'pollen';

const clamp = (x: number) => Math.max(0, Math.min(1, x));
function noise(x: number, y: number) {
  const hash = (a: number, b: number) => {
    const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const i = Math.floor(x), j = Math.floor(y);
  const u = x - i, v = y - j;
  return (1 - v) * ((1 - u) * hash(i, j) + u * hash(i + 1, j)) +
    v * ((1 - u) * hash(i, j + 1) + u * hash(i + 1, j + 1));
}

// Sample a fixed time interval so changing FPS never changes the sheet's pixels.
export function renderEffect(effect: Effect, size: number, frame: number, count: number, seed: number) {
  const pixels = new Uint8ClampedArray(size * size * 4);
  const t = frame / (count - 1);
  const sparks = Array.from({ length: effect === 'pollen' ? 18 : 9 }, (_, i) => {
    const a = noise(i, seed + 4) * Math.PI * 2;
    const travel = (0.23 + noise(i, seed) * 0.60) * (0.6 + t * 0.4);
    return { c: Math.cos(a), s: Math.sin(a), travel, width: 0.009 + noise(i, seed + 7) * 0.018 };
  });
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i + 0.5) * 2 / size - 1, y = (j + 0.5) * 2 / size - 1;
    const r = Math.hypot(x, y);
    if(effect==='ripple'){
      const radius=0.12+0.78*t;
      const glow=clamp(1-Math.abs(r-radius+0.025*noise(x*8+seed,y*8))/0.082);
      const k=4*(j*size+i);
      pixels.set([92,215,251,Math.round(glow*(1-t)*255)],k);
      continue;
    }
    if (r > 0.98) continue;
    const u = x * 5 + seed * 13, v = y * 5 + t * 1.8;
    const grain = noise(u, v) * 0.53 + noise(u * 2, v * 2) * 0.28 +
      noise(u * 5, v * 5) * 0.14 + noise(u * 10, v * 10) * 0.05;
    const a = Math.atan2(y, x) + seed * 0.73 + t * 0.13;
    const cloud = Math.hypot(x, y + t * 0.19);
    const radius = effect === 'mist' ? 0.32 + t * 0.33 : 0.27 + t * 0.24;
    const smoke = clamp((radius - cloud) * 4 + (grain - 0.5) * 3.6) *
      (effect === 'mist' ? 0.91 - t * 0.55 : 0.16 + t * 0.38);
    let heat = 0;
    if (effect === 'aurora') {
      const ray = Math.pow(Math.max(0, Math.cos(a * 7 + Math.sin(a * 3) * 0.85)), 4);
      const reach = (0.31 + ray * (0.42 + 0.13 * Math.sin(a * 4)) + 0.33 * (grain - 0.5)) * (1 - 0.57 * t);
      heat = clamp((1 - r / Math.max(0.03, reach)) * 1.87 + grain * 0.28) * (1 - 0.44 * t);
      heat += Math.exp(-r * 5.8) * (0.62 - 0.34 * t);
    }
    if (effect !== 'mist') {
      for (const p of sparks) {
        const dy = y - t * t * 0.095;
        const cross = Math.abs(x * p.s - dy * p.c);
        if (cross > p.width) continue;
        const along = Math.abs(x * p.c + dy * p.s - p.travel);
        heat = Math.max(heat, clamp(1.1 - along / (p.width * 4) - cross / p.width) * (1 - 0.25 * t));
      }
    }
    const fire = clamp(heat * 2.2);
    const haze = effect === 'pollen' ? 0 : smoke * (1 - fire);
    const alpha = fire + haze;
    if (alpha < 0.035) continue;
    const grey = 62 + grain * 145;
    const index = (j * size + i) * 4;
    // Temper the palette to resemble a low-resolution console texture.
    const mix = (hot: number, cool: number) => Math.round((hot * fire + cool * haze) / alpha / 8) * 8;
    pixels[index] = mix(98, grey*0.62);
    pixels[index + 1] = mix(120 + 135 * clamp(heat * 1.15), grey*0.88);
    pixels[index + 2] = mix(255, grey+42);
    pixels[index + 3] = Math.round(alpha * clamp((0.98 - r) * 12) * 31) * 255 / 31;
  }
  return pixels;
}

export function sheetLayout(size: number, count: number, columns: number, fps: number) {
  return {
    fps, columns, rows: Math.ceil(count / columns), frameCount: count,
    width: columns * size, height: Math.ceil(count / columns) * size,
    frames: Array.from({ length: count }, (_, i) => ({
      x: i % columns * size, y: Math.floor(i / columns) * size, w: size, h: size,
    })),
  };
}
