import { PLACES_BY_ID } from '../data/places';
import type { AreaPreset, CompareState, ExagPreset, Place, SurfaceStyle } from '../types';
import { encodeMeasure, type MeasureGeometry } from './measure';
import type { MapViewport } from './projects';

export interface ShareState {
  place: Place;
  style: SurfaceStyle;
  colors: boolean;
  monuments: boolean;
  area: AreaPreset;
  exag: ExagPreset;
  view3d: boolean;
}

export interface ShareExtras {
  /** Map centre and zoom to reopen, used for saved 2D views. */
  viewport?: MapViewport | null;
  /** Measurement to show. A measurement link always opens the 2D map. */
  measure?: MeasureGeometry | null;
  measureName?: string | null;
  /** Side-by-side comparison of two surfaces, shown on the 2D map. */
  compare?: CompareState | null;
}

const COMPARE_VALUES: SurfaceStyle[] = ['aerial', 'lidar', 'historic'];

/** Read the compare link parameter: two surface names, for example "lidar,aerial". */
export function parseCompareParam(raw: string | null | undefined): CompareState | null {
  if (!raw) return null;
  const parts = raw.split(',');
  if (parts.length !== 2) return null;
  const [left, right] = parts;
  if (!(COMPARE_VALUES as string[]).includes(left) || !(COMPARE_VALUES as string[]).includes(right)) return null;
  return { left: left as SurfaceStyle, right: right as SurfaceStyle };
}

/** Short link path and query that reopen the app in the given state. */
export function buildShareUrl(state: ShareState, extras: ShareExtras = {}): string {
  const { place, style, colors, monuments, area, exag, view3d } = state;
  const params = new URLSearchParams();
  if (PLACES_BY_ID[place.id]) {
    params.set('p', place.id);
  } else {
    params.set('lat', place.lat.toFixed(6));
    params.set('lon', place.lon.toFixed(6));
    params.set('n', (place.name || 'Dropped pin').slice(0, 80));
    params.set('c', place.category);
    params.set('r', (place.region || 'Bavaria').slice(0, 80));
  }
  params.set('style', style);
  params.set('colors', colors ? '1' : '0');
  params.set('mon', monuments ? '1' : '0');
  params.set('area', area);
  params.set('relief', exag);

  const measure = extras.measure && extras.measure.points.length > 0 ? extras.measure : null;
  const compare = extras.compare ?? null;
  if (measure) {
    params.set('ml', encodeMeasure(measure));
    const name = extras.measureName?.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (name) params.set('mn', name);
  } else {
    if (view3d && !compare) params.set('view', '3d');
    if (compare) params.set('cmp', `${compare.left},${compare.right}`);
    if (extras.viewport) {
      params.set('vc', `${extras.viewport.lat.toFixed(6)},${extras.viewport.lon.toFixed(6)}`);
      params.set('zoom', extras.viewport.zoom.toFixed(2));
    }
  }
  return `${window.location.pathname}?${params.toString()}`;
}

/** Copy text to the clipboard. Falls back to the older copy command when the async API is blocked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the older method.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.left = '0';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
