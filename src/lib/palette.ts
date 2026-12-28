type Stop = { t: number; rgb: [number, number, number] };

/**
 * Natural height colours for every mode: green valley ground, rising through meadow,
 * olive and warm earth to brown rock and pale limestone on the highest summits. The stops
 * are smooth so small height changes stay readable over LiDAR hillshade, and the same
 * height always gets the same colour on the 2D map and in 3D.
 */
const STOPS: Stop[] = [
  { t: 0.0, rgb: [58, 110, 82] }, // valley green
  { t: 0.12, rgb: [86, 136, 96] }, // forest green
  { t: 0.26, rgb: [128, 160, 104] }, // meadow green
  { t: 0.4, rgb: [170, 176, 112] }, // olive grass
  { t: 0.54, rgb: [200, 176, 118] }, // warm earth
  { t: 0.68, rgb: [186, 148, 110] }, // clay and brown slope
  { t: 0.8, rgb: [158, 140, 124] }, // rocky brown
  { t: 0.9, rgb: [154, 150, 145] }, // grey rock
  { t: 0.96, rgb: [190, 187, 181] }, // pale rock
  { t: 1.0, rgb: [238, 235, 229] }, // limestone summit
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

/** CSS gradient across the full ramp, matching the height colour overlay and the 3D height colours. */
export function relativeHeightGradient(steps = 9): string {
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
