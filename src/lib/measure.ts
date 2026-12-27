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

const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export interface DirectLine {
  /** Straight-line distance from the first point to the last, in meters. */
  meters: number;
  /** Compass bearing from the first point to the last, in degrees clockwise from north. null at one spot. */
  bearing: number | null;
  /** 8-point compass label for the bearing: N, NE, E and so on. */
  compass: string | null;
}

/** Straight-line distance and bearing from the first point to the last point of a line. */
export function directLine(points: MeasurePoint[]): DirectLine | null {
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const meters = haversineKm(first.lat, first.lon, last.lat, last.lon) * 1000;
  if (meters < 0.5) return { meters, bearing: null, compass: null };
  const phi1 = (first.lat * Math.PI) / 180;
  const phi2 = (last.lat * Math.PI) / 180;
  const dLon = ((last.lon - first.lon) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  const bearing = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const compass = COMPASS_POINTS[Math.round(bearing / 45) % 8];
  return { meters, bearing, compass };
}

export interface AreaExtent {
  /** North-south size in meters. */
  ns: number;
  /** East-west size in meters. */
  ew: number;
}

/** North-south and east-west size of the box around the points, in meters. */
export function areaExtent(points: MeasurePoint[]): AreaExtent | null {
  if (points.length < 2) return null;
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const point of points) {
    if (point.lon < west) west = point.lon;
    if (point.lon > east) east = point.lon;
    if (point.lat < south) south = point.lat;
    if (point.lat > north) north = point.lat;
  }
  const lat0 = (south + north) / 2;
  const lon0 = (west + east) / 2;
  return {
    ns: haversineKm(south, lon0, north, lon0) * 1000,
    ew: haversineKm(lat0, west, lat0, east) * 1000,
  };
}

/** Average slope in percent along a line: net height change over the line length. null when unknown. */
export function averageSlopePercent(values: Array<number | null>, meters: number): number | null {
  if (meters <= 0) return null;
  let first: number | null = null;
  let last: number | null = null;
  for (const value of values) {
    if (value == null || !Number.isFinite(value)) continue;
    if (first == null) first = value;
    last = value;
  }
  if (first == null || last == null) return null;
  return ((last - first) / meters) * 100;
}

/** A distance line or area outline, as shown by the measure tool and saved in projects. */
export interface MeasureGeometry {
  mode: MeasureMode;
  points: MeasurePoint[];
}

/** Bounds used to accept coordinates when reading a shared link. Slightly wider than Bavaria. */
const LINK_LAT_MIN = 46.7;
const LINK_LAT_MAX = 51.0;
const LINK_LON_MIN = 8.15;
const LINK_LON_MAX = 14.65;

/** Text for a link parameter: d or a, then lat,lon pairs. Example: "d,47.4210000,10.9850000,47.4220000,10.9870000". */
export function encodeMeasure(geometry: MeasureGeometry): string {
  const parts: string[] = [geometry.mode === 'area' ? 'a' : 'd'];
  for (const point of geometry.points.slice(0, MAX_MEASURE_POINTS)) {
    // 7 decimals keep a point within about 1 cm, so a shared line has the same length and area.
    parts.push(point.lat.toFixed(7), point.lon.toFixed(7));
  }
  return parts.join(',');
}

/** Read the measure link parameter. Returns null when it is missing or not valid. */
export function parseMeasureParam(raw: string | null | undefined): MeasureGeometry | null {
  if (!raw) return null;
  const parts = raw.split(',');
  const mode: MeasureMode | null = parts[0] === 'd' ? 'distance' : parts[0] === 'a' ? 'area' : null;
  if (!mode) return null;
  const rest = parts.slice(1);
  if (rest.length < 2 || rest.length % 2 !== 0) return null;
  const count = rest.length / 2;
  if (count > MAX_MEASURE_POINTS) return null;
  const points: MeasurePoint[] = [];
  for (let i = 0; i < count; i++) {
    const lat = Number(rest[i * 2]);
    const lon = Number(rest[i * 2 + 1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat < LINK_LAT_MIN || lat > LINK_LAT_MAX || lon < LINK_LON_MIN || lon > LINK_LON_MAX) return null;
    points.push({ lat, lon });
  }
  return { mode, points };
}

export interface MeasureMapView {
  lon: number;
  lat: number;
  zoom: number;
  /** Map corners to fit when the measurement is wider than a single spot. */
  bounds?: [[number, number], [number, number]];
}

/** Map view that shows all points of a measurement: a close zoom for one spot, bounds for a line or area. */
export function measureMapView(points: MeasurePoint[]): MeasureMapView | null {
  if (points.length === 0) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const point of points) {
    if (point.lon < west) west = point.lon;
    if (point.lon > east) east = point.lon;
    if (point.lat < south) south = point.lat;
    if (point.lat > north) north = point.lat;
  }
  const lon = (west + east) / 2;
  const lat = (south + north) / 2;
  const spanY = (north - south) * 111320;
  const spanX = (east - west) * 111320 * Math.cos((lat * Math.PI) / 180);
  if (Math.max(spanX, spanY) < 30) return { lon, lat, zoom: 16.5 };
  return {
    lon,
    lat,
    zoom: 14,
    bounds: [
      [west, south],
      [east, north],
    ],
  };
}
