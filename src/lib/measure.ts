import { haversineKm } from './geo';

export type MeasureMode = 'distance' | 'area';

/** The most points a measure line or polygon can hold. */
export const MAX_MEASURE_POINTS = 80;

export interface MeasurePoint {
  lat: number;
  lon: number;
}

export interface MeasureProfile {
  /** Official heights in meters along the path, from start to end. null where no official height exists. */
  values: Array<number | null>;
}

/** Length of the path in meters. Set closed to include the edge from the last point back to the first. */
export function pathLengthMeters(points: MeasurePoint[], closed = false): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineKm(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon) * 1000;
  }
  if (closed && points.length > 2) {
    const first = points[0];
    const last = points[points.length - 1];
    total += haversineKm(last.lat, last.lon, first.lat, first.lon) * 1000;
  }
  return total;
}

/**
 * Area of the polygon in square meters. Uses a local flat projection around the centroid,
 * which is accurate to a fraction of a percent for the sizes that can be clicked on a map.
 */
export function polygonAreaSquareMeters(points: MeasurePoint[]): number {
  const n = points.length;
  if (n < 3) return 0;
  let lat0 = 0;
  let lon0 = 0;
  for (const p of points) {
    lat0 += p.lat;
    lon0 += p.lon;
  }
  lat0 /= n;
  lon0 /= n;
  const mPerLat = 110574;
  const mPerLon = 111320 * Math.cos((lat0 * Math.PI) / 180);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const ax = (a.lon - lon0) * mPerLon;
    const ay = (a.lat - lat0) * mPerLat;
    const bx = (b.lon - lon0) * mPerLon;
    const by = (b.lat - lat0) * mPerLat;
    sum += ax * by - bx * ay;
  }
  return Math.abs(sum) / 2;
}

/** Points at even intervals along the path, from the first point to the last. */
export function sampleAlongPath(points: MeasurePoint[], count: number): MeasurePoint[] {
  if (points.length < 2 || count < 2) return points.slice();
  const legs: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = haversineKm(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon) * 1000;
    legs.push(d);
    total += d;
  }
  if (total <= 0) return [points[0]];
  const out: MeasurePoint[] = [];
  let leg = 0;
  let legStart = 0;
  for (let s = 0; s < count; s++) {
    const target = (total * s) / (count - 1);
    while (leg < legs.length - 1 && target > legStart + legs[leg]) {
      legStart += legs[leg];
      leg++;
    }
    const a = points[leg];
    const b = points[leg + 1];
    const f = legs[leg] > 0 ? Math.min(1, Math.max(0, (target - legStart) / legs[leg])) : 0;
    out.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f });
  }
  return out;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 1000) return `${Math.round(meters).toLocaleString('en-US')} m`;
  if (meters < 10000) return `${(meters / 1000).toFixed(2)} km`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatArea(squareMeters: number): string {
  if (!Number.isFinite(squareMeters) || squareMeters < 0) return '—';
  if (squareMeters < 10000) return `${Math.round(squareMeters).toLocaleString('en-US')} m²`;
  if (squareMeters < 1e6) return `${(squareMeters / 10000).toFixed(2)} ha`;
  return `${(squareMeters / 1e6).toFixed(2)} km²`;
}

export interface ClimbStats {
  up: number;
  down: number;
  min: number;
  max: number;
  /** Number of samples that lie outside the official height data. */
  missing: number;
}

/** Climb, descent and range from a line of official heights. */
export function climbStats(values: Array<number | null>): ClimbStats | null {
  let up = 0;
  let down = 0;
  let min = Infinity;
  let max = -Infinity;
  let missing = 0;
  let prev: number | null = null;
  for (const v of values) {
    if (v == null || !Number.isFinite(v)) {
      missing++;
      prev = null;
      continue;
    }
    if (v < min) min = v;
    if (v > max) max = v;
    if (prev != null) {
      const d = v - prev;
      if (d > 0) up += d;
      else down -= d;
    }
    prev = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { up, down, min, max, missing };
}
