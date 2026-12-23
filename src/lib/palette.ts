/** Absolute Bavaria elevation palette: lowlands to summit, 280 m to 2,960 m. */
export const PALETTE_MIN_HEIGHT = 280;
export const PALETTE_MAX_HEIGHT = 2960;

type Stop = { t: number; rgb: [number, number, number] };

const STOPS: Stop[] = [
  { t: 0.0, rgb: [47, 91, 80] }, // deep valley teal
  { t: 0.12, rgb: [76, 125, 99] }, // forest green
  { t: 0.28, rgb: [127, 154, 108] }, // meadow sage
  { t: 0.44, rgb: [179, 177, 118] }, // olive gold
  { t: 0.58, rgb: [210, 173, 114] }, // warm ochre
  { t: 0.72, rgb: [207, 149, 105] }, // clay
  { t: 0.85, rgb: [220, 184, 147] }, // pale sandstone
  { t: 1.0, rgb: [246, 239, 226] }, // limestone cream
];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function paletteAtT(t: number): [number, number, number] {
  const x = clamp01(t);
  for (let i = 1; i < STOPS.length; i++) {
    const prev = STOPS[i - 1];
    const next = STOPS[i];
    if (x <= next.t) {
      const f = (x - prev.t) / (next.t - prev.t);
      return [
        Math.round(prev.rgb[0] + (next.rgb[0] - prev.rgb[0]) * f),
        Math.round(prev.rgb[1] + (next.rgb[1] - prev.rgb[1]) * f),
        Math.round(prev.rgb[2] + (next.rgb[2] - prev.rgb[2]) * f),
      ];
    }
  }
  return [...STOPS[STOPS.length - 1].rgb] as [number, number, number];
}

export function paletteAtHeight(height: number): [number, number, number] {
  const t = (height - PALETTE_MIN_HEIGHT) / (PALETTE_MAX_HEIGHT - PALETTE_MIN_HEIGHT);
  return paletteAtT(t);
}

export function buildPaletteLut(size = 2048): Uint8Array {
  const lut = new Uint8Array(size * 3);
  for (let i = 0; i < size; i++) {
    const [r, g, b] = paletteAtT(i / (size - 1));
    lut[i * 3] = r;
    lut[i * 3 + 1] = g;
    lut[i * 3 + 2] = b;
  }
  return lut;
}

export function heightCssColor(height: number): string {
  const [r, g, b] = paletteAtHeight(height);
  return `rgb(${r}, ${g}, ${b})`;
}

/** CSS gradient of absolute height colors across the local range (used for the LiDAR relief legend). */
export function absoluteHeightGradient(min: number, max: number, steps = 8): string {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max - min < 0.5) {
    return heightCssColor(Number.isFinite(min) ? min : 0);
  }
  const stops: string[] = [];
  for (let i = 0; i < steps; i++) {
    const f = i / (steps - 1);
    const h = min + (max - min) * f;
    stops.push(`${heightCssColor(h)} ${(f * 100).toFixed(1)}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

/** CSS gradient across the full ramp, matching the relative "Height colors" surface. */
export function relativeHeightGradient(steps = 8): string {
  const stops: string[] = [];
  for (let i = 0; i < steps; i++) {
    const f = i / (steps - 1);
    const [r, g, b] = paletteAtT(f);
    stops.push(`rgb(${r}, ${g}, ${b}) ${(f * 100).toFixed(1)}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

/** Pick a friendly contour interval so roughly 10–16 index lines cross the view. */
export function niceContourInterval(rangeMeters: number): number {
  const range = Math.max(rangeMeters, 1);
  const target = range / 14;
  const exp = Math.floor(Math.log10(Math.max(target, 1e-6)));
  const base = Math.pow(10, exp);
  const fraction = target / base;
  let nice: number;
  if (fraction < 1.5) nice = 1;
  else if (fraction < 3) nice = 2;
  else if (fraction < 4) nice = 2.5;
  else if (fraction < 7) nice = 5;
  else nice = 10;
  const interval = nice * base;
  return interval >= 1 ? Math.round(interval) : Math.max(1, Math.round(interval * 10) / 10);
}
