import { CATEGORY_META, PLACES } from '../data/places';
import type { Category, Place } from '../types';
import { normalizeText } from './geo';

const PHOTON_BASE = 'https://photon.komoot.io';
const BAVARIA_BBOX = '8.8,47.2,13.9,50.6';

export interface ReverseInfo {
  placeName: string;
  county: string;
}

function localScore(place: Place, normalizedQuery: string, tokens: string[]): number {
  const name = normalizeText(place.name);
  const local = place.localName ? normalizeText(place.localName) : '';
  const aliases = (place.aliases ?? []).map(normalizeText);
  const region = normalizeText(place.region);
  const category = normalizeText(CATEGORY_META[place.category].plural);
  const names = [name, local, ...aliases].filter(Boolean);
  const haystack = [...names, region, category].join(' ');

  if (!tokens.every((token) => haystack.includes(token))) return 0;

  let score = 10;
  if (names.some((n) => n === normalizedQuery)) score = 100;
  else if (names.some((n) => n.startsWith(normalizedQuery))) score = 80;
  else if (name.includes(normalizedQuery) || aliases.some((a) => a.includes(normalizedQuery))) score = 60;
  else if (region.includes(normalizedQuery) || category.includes(normalizedQuery)) score = 35;
  if (place.featured) score += 4;
  return score;
}

/** Instant matches from the hand-picked Bavaria guide. */
export function searchLocalPlaces(query: string): Place[] {
  const q = normalizeText(query);
  if (!q) return [];
  const tokens = q.split(' ').filter(Boolean);
  return PLACES.map((place) => ({ place, score: localScore(place, q, tokens) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name))
    .map((entry) => entry.place);
}

const USEFUL_VALUES = new Set([
  'peak',
  'mountain_range',
  'ridge',
  'volcano',
  'hill',
  'lake',
  'reservoir',
  'river',
  'canal',
  'water',
  'island',
  'islet',
  'castle',
  'palace',
  'ruins',
  'monastery',
  'abbey',
  'church',
  'cathedral',
  'chapel',
  'attraction',
  'viewpoint',
  'national_park',
  'protected_area',
  'nature_reserve',
  'forest',
  'glacier',
  'gorge',
  'valley',
  'waterfall',
  'cave_entrance',
  'spring',
  'memorial',
  'zoo',
  'theme_park',
  'park',
  'garden',
  'archaeological_site',
  'fort',
  'manor',
  'city',
  'town',
  'village',
  'hamlet',
  'municipality',
  'locality',
]);

const USEFUL_TYPES = new Set(['city', 'town', 'village', 'hamlet', 'municipality', 'locality', 'district', 'county']);

const REJECTED_TYPES = new Set([
  'house',
  'street',
  'path',
  'road',
  'bus_stop',
  'railway',
  'restaurant',
  'bar',
  'cafe',
  'hotel',
  'shop',
  'company',
  'school',
  'hospital',
  'postcode',
  'postal_code',
]);

function cleanCounty(county: string | undefined): string {
  if (!county) return '';
  return county
    .replace(/^Landkreis\s+/i, '')
    .replace(/^Kreis\s+/i, '')
    .replace(/\s*\(district\)\s*$/i, '')
    .replace(/^Stadt\s+/i, '')
    .trim();
}

function categoryFromOsm(key: string, value: string, type: string): Category {
  if (['peak', 'mountain_range', 'ridge', 'volcano', 'hill', 'glacier'].includes(value)) return 'mountain';
  if (['lake', 'reservoir', 'river', 'canal', 'water', 'waterfall', 'spring', 'island', 'islet'].includes(value)) return 'lake';
  if (
    ['castle', 'palace', 'ruins', 'monastery', 'abbey', 'church', 'cathedral', 'chapel', 'attraction', 'viewpoint', 'memorial', 'zoo', 'theme_park', 'archaeological_site', 'fort', 'manor'].includes(value) ||
    (['city', 'town', 'village', 'hamlet'].includes(type) && key !== 'natural')
  ) {
    return 'town';
  }
  if (['national_park', 'protected_area', 'nature_reserve', 'forest', 'gorge', 'valley', 'park', 'garden', 'cave_entrance'].includes(value)) {
    return 'nature';
  }
  return 'nature';
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_key?: string;
    osm_value?: string;
    osm_type?: string;
    osm_id?: number;
    type?: string;
    name?: string;
    city?: string;
    town?: string;
    village?: string;
    county?: string;
    state?: string;
    country?: string;
  };
}

/** Live search through Photon (OpenStreetMap data), limited to Bavaria. */
export async function searchPhotonPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({
    q: query.trim(),
    limit: '10',
    lang: 'en',
    bbox: BAVARIA_BBOX,
  });
  const res = await fetch(`${PHOTON_BASE}/api/?${params.toString()}`, {
    signal,
    headers: { Accept: 'application/json' },
    // Photon answers browsers with 403 when a Referer is sent, and without CORS headers.
    // Leaving the Referer out keeps live search working on any host.
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok) throw new Error(`Search service answered ${res.status}`);
  const data = (await res.json()) as { features?: PhotonFeature[] };
  const features = Array.isArray(data.features) ? data.features : [];

  const results: Place[] = [];
  const seen = new Set<string>();

  for (const feature of features) {
    const p = feature.properties ?? {};
    const coords = feature.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const [lon, lat] = coords;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const state = (p.state ?? '').toLowerCase();
    const country = (p.country ?? '').toLowerCase();
    if (country !== 'germany' || (state !== 'bavaria' && state !== 'bayern')) continue;

    const type = (p.type ?? '').toLowerCase();
    const value = (p.osm_value ?? '').toLowerCase();
    if (REJECTED_TYPES.has(type) || REJECTED_TYPES.has(value)) continue;
    if (!USEFUL_VALUES.has(value) && !USEFUL_TYPES.has(type)) continue;

    const name = (p.name || p.city || '').trim();
    if (!name) continue;

    const dedupeKey = `${normalizeText(name)}|${lat.toFixed(2)}|${lon.toFixed(2)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const category = categoryFromOsm((p.osm_key ?? '').toLowerCase(), value, type);
    const county = cleanCounty(p.county);
    const city = (p.city || p.town || p.village || '').trim();
    const regionParts: string[] = [];
    if (county) regionParts.push(county);
    else if (city && normalizeText(city) !== normalizeText(name)) regionParts.push(city);
    else regionParts.push('Bavaria');

    const near = city && normalizeText(city) !== normalizeText(name) ? ` near ${city}` : '';
    const place: Place = {
      id: `osm-${lat.toFixed(5)}-${lon.toFixed(5)}`,
      name,
      lat,
      lon,
      category,
      region: regionParts.join(' · '),
      description: `A place${near} in ${regionParts[0] === 'Bavaria' ? 'Bavaria' : regionParts[0]}. Found with OpenStreetMap search.`,
      aliases: [name, city].filter(Boolean),
      source: 'search',
    };
    results.push(place);
    if (results.length >= 6) break;
  }

  return results;
}

/** Merge instant guide matches with live results, avoiding near-duplicates. */
export function searchAllPlaces(query: string, signal?: AbortSignal): { local: Place[]; remote: Promise<Place[]> } {
  return {
    local: searchLocalPlaces(query),
    remote: searchPhotonPlaces(query, signal),
  };
}

/** Find the town or municipality for a coordinate (used for dropped pins). */
export async function reverseGeocode(lat: number, lon: number, signal?: AbortSignal): Promise<ReverseInfo | null> {
  const params = new URLSearchParams({
    lon: lon.toFixed(6),
    lat: lat.toFixed(6),
    lang: 'en',
    limit: '3',
    bbox: BAVARIA_BBOX,
  });
  const res = await fetch(`${PHOTON_BASE}/reverse?${params.toString()}`, {
    signal,
    headers: { Accept: 'application/json' },
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { features?: PhotonFeature[] };
  const features = Array.isArray(data.features) ? data.features : [];
  for (const feature of features) {
    const p = feature.properties ?? {};
    if ((p.country ?? '').toLowerCase() !== 'germany') continue;
    const state = (p.state ?? '').toLowerCase();
    if (state !== 'bavaria' && state !== 'bayern') continue;
    const county = cleanCounty(p.county);
    const placeName = (
      p.city ||
      p.town ||
      p.village ||
      (['city', 'town', 'village', 'hamlet'].includes((p.type ?? '').toLowerCase()) ? p.name : '') ||
      county ||
      ''
    ).trim();
    if (!placeName) continue;
    return { placeName, county: county || placeName };
  }
  return null;
}

/** Exported for tests and edge-case copy. */
export function nearestLocalPlace(lat: number, lon: number, maxKm = 3): Place | null {
  let best: Place | null = null;
  let bestDist = Infinity;
  for (const place of PLACES) {
    const dx = (place.lon - lon) * Math.cos((lat * Math.PI) / 180) * 111.32;
    const dy = (place.lat - lat) * 110.57;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < bestDist) {
      bestDist = d;
      best = place;
    }
  }
  return best && bestDist <= maxKm ? best : null;
}
