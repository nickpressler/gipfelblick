type Stop = { t: number; rgb: [number, number, number] };

/**
 * One colour ramp for every mode: deep fjord blue in the lowest ground, rising through
 * sea blue, teal, jade, sunlit lime and yellow to amber, vermilion, rose and violet,
 * with pale snow on the highest summits. The stops are smooth and well separated so small
 * height changes stay readable over LiDAR hillshade, and the same height always gets the
 * same colour in Explore, Relic hunting and Hiking, on the 2D map and in 3D alike.
 */
const STOPS: Stop[] = [
  { t: 0.0, rgb: [22, 64, 102] }, // deep fjord blue
  { t: 0.11, rgb: [26, 112, 154] }, // sea blue
  { t: 0.22, rgb: [46, 158, 154] }, // lagoon teal
  { t: 0.33, rgb: [110, 194, 120] }, // jade green
  { t: 0.43, rgb: [190, 216, 96] }, // sunlit lime
  { t: 0.53, rgb: [248, 216, 84] }, // sun yellow
  { t: 0.63, rgb: [250, 168, 74] }, // amber
  { t: 0.73, rgb: [236, 114, 82] }, // vermilion
  { t: 0.82, rgb: [200, 76, 114] }, // rose
  { t: 0.9, rgb: [154, 74, 158] }, // violet
  { t: 1.0, rgb: [248, 238, 252] }, // pale snow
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
