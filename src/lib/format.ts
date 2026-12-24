import { AREA_HALF_METERS, type AreaPreset, type Place } from '../types';

export function formatMeters(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${Math.round(value).toLocaleString('en-US')} m`;
}

export function formatMetersNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return Math.round(value).toLocaleString('en-US');
}

export function formatCoord(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lon).toFixed(4)}° ${ew}`;
}

/** Identity of a place's geometry, ignoring its display name. */
export function placeIdentity(place: Place): string {
  return `${place.lat.toFixed(5)}|${place.lon.toFixed(5)}|${place.offsetE ?? 0}|${place.offsetN ?? 0}`;
}

/** Identity of a terrain request, including area size. */
export function placeFetchKey(place: Place, area: AreaPreset): string {
  return `${placeIdentity(place)}|${area}|${AREA_HALF_METERS[area]}`;
}

export function niceTime(date: Date): string {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
