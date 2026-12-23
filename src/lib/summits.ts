import type { Place } from '../types';

export interface Summit {
  name: string;
  lat: number;
  lon: number;
  ele: number | null;
}

export interface SummitBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

let summits: Summit[] | null = null;
let loading: Promise<Summit[]> | null = null;

/**
 * Named summits in Bavaria with an elevation, from OpenStreetMap (ODbL).
 * Stored as a compact static file and loaded the first time hiking mode asks for it.
 */
export function loadSummits(): Promise<Summit[]> {
  if (summits) return Promise.resolve(summits);
  if (!loading) {
    loading = fetch('/data/summits.json')
      .then((res) => (res.ok ? res.json() : []))
      .then((rows: unknown) => {
        const list: Summit[] = [];
        if (Array.isArray(rows)) {
          for (const row of rows) {
            if (!Array.isArray(row) || row.length < 4) continue;
            const [name, lat, lon, ele] = row as [string, number, number, number | null];
            if (typeof name !== 'string' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
            list.push({ name, lat, lon, ele: typeof ele === 'number' && Number.isFinite(ele) ? ele : null });
          }
        }
        summits = list;
        return list;
      })
      .catch(() => {
        loading = null;
        return [];
      });
  }
  return loading;
}

/** Summits inside the view, highest first, capped so labels stay readable. */
export function summitsInBounds(bounds: SummitBounds, limit: number): Summit[] {
  if (!summits) return [];
  const out: Summit[] = [];
  for (const s of summits) {
    if (s.lon < bounds.west || s.lon > bounds.east || s.lat < bounds.south || s.lat > bounds.north) continue;
    out.push(s);
  }
  out.sort((a, b) => (b.ele ?? -1) - (a.ele ?? -1));
  return out.slice(0, limit);
}

export function summitToPlace(summit: Summit): Place {
  return {
    id: `summit-${summit.lat.toFixed(4)}-${summit.lon.toFixed(4)}`,
    name: summit.name,
    lat: summit.lat,
    lon: summit.lon,
    category: 'mountain',
    region: 'Summit · Bavaria',
    description:
      summit.ele != null
        ? `A summit at ${summit.ele.toLocaleString('en-US')} m, shown because Hiking mode is on. Summit data: OpenStreetMap.`
        : 'A summit shown because Hiking mode is on. Summit data: OpenStreetMap.',
    knownHeight: summit.ele ?? undefined,
    source: 'summit',
  };
}
