import type {
  AreaPreset,
  GeoBounds,
  HeightGridData,
  Place,
  TerrainPayload,
  UTM,
} from '../types';
import { AREA_HALF_METERS } from '../types';
import { placeFetchKey, placeIdentity } from './format';
import { lonLatToUtm32 } from './geo';
import { niceContourInterval } from './palette';
import { COMPACT_TEXTURES, TEXTURE_SIZE, buildTerrainTextures } from './terrainArt';

const HEIGHT_API = 'https://geoservices.bayern.de/bvvapi/od/hoehen';
// Same-origin helper (Vite dev/preview server, Cloudflare Pages Function, or any own host).
const HEIGHT_PROXY = '/api/elevation/list';
// Public helper that ships with the online demo, so a plain static host also works.
const HEIGHT_HOSTED_HELPER = 'https://gipfelblick-elevation.nick-pressler.workers.dev/api/elevation/list';
const HEIGHT_HELPERS = [HEIGHT_PROXY, HEIGHT_HOSTED_HELPER];
const WMS_DOP20 = 'https://geoservices.bayern.de/od/wms/dop/v1/dop20';
const WMS_RELIEF = 'https://geoservices.bayern.de/od/wms/dgm/v1/relief';
const WMS_HISTORIC = 'https://geoservices.bayern.de/od/wms/hist/v1/histkarten';

export const GRID_N = 97;
// The service documents 4,000 points, but large batches also time out under load.
// Small batches, a few at a time, with a split-and-retry fallback are reliable.
const BATCH_SIZE = 800;
const BATCH_WORKERS = 4;
const MIN_SPLIT_SIZE = 90;
const MAX_SPLIT_DEPTH = 4;
// The WMS images match TEXTURE_SIZE: 2048 px on tablets/desktops, 1536 px on phones.
const WMS_SIZE = TEXTURE_SIZE;
// Each payload holds several large textures now, so keep only a small memory cache.
const MAX_CACHE = COMPACT_TEXTURES ? 1 : 2;

export class OutsideBavariaError extends Error {
  constructor() {
    super('OUTSIDE_BAVARIA');
    this.name = 'OutsideBavariaError';
  }
}

export class DataServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DataServiceError';
  }
}

const terrainCache = new Map<string, TerrainPayload>();
// After the first batch tells us there is no working same-origin helper, do not ask again.
let sameOriginHelperUsable: boolean | null = null;

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

async function requestWithTimeout(
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();

  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (timedOut) throw new DataServiceError('The official service took too long to answer.');
    if (err instanceof DataServiceError) throw err;
    throw new DataServiceError('We could not reach the official service. Check your internet connection.');
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function readHeightJson(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new DataServiceError('The height service sent an unexpected answer.');
  }
}

type BatchOutcome =
  | { ok: true; values: Array<number | null> }
  | { ok: false; retryable: boolean; message: string };

function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function busyOutcome(): BatchOutcome {
  return { ok: false, retryable: true, message: 'The official height service is busy right now.' };
}

function parseHeightData(data: unknown, expected: number): BatchOutcome {
  const raw = (data as { coords?: unknown })?.coords;
  if (!Array.isArray(raw) || raw.length !== expected) {
    return { ok: false, retryable: false, message: 'The height service sent an incomplete answer.' };
  }
  return {
    ok: true,
    values: raw.map((entry) =>
      Array.isArray(entry) && typeof entry[2] === 'number' && Number.isFinite(entry[2])
        ? (entry[2] as number)
        : null,
    ),
  };
}

async function postHeightBatch(
  coords: Array<[number, number]>,
  signal: AbortSignal | undefined,
): Promise<BatchOutcome> {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ srid: 25832, coords }),
  };

  let data: unknown;

  // 1. Try the app's height helpers: same-origin first, then the hosted helper.
  //    A static host with an HTML fallback page returns 200 HTML here, so check that the
  //    answer is real JSON before accepting it.
  for (let i = 0; i < HEIGHT_HELPERS.length; i++) {
    const helper = HEIGHT_HELPERS[i];
    const isSameOrigin = i === 0;
    if (isSameOrigin && sameOriginHelperUsable === false) continue;
    const markSameOriginMissing = () => {
      if (isSameOrigin) sameOriginHelperUsable = false;
    };
    try {
      const res = await requestWithTimeout(helper, init, signal, 20000);
      if (res.ok) {
        const text = await res.text();
        try {
          data = JSON.parse(text) as unknown;
          if (isSameOrigin) sameOriginHelperUsable = true;
          break;
        } catch {
          // Not JSON (for example a static host's HTML fallback page). Try the next helper.
          markSameOriginMissing();
        }
      } else if (res.status === 404 || res.status === 405 || res.status === 501) {
        // No helper at this address. Try the next helper.
        markSameOriginMissing();
      } else if (res.status === 413) {
        return { ok: false, retryable: false, message: 'The height helper rejected the request.' };
      } else if (res.status === 429 || res.status >= 500) {
        return busyOutcome();
      } else {
        return { ok: false, retryable: false, message: `The height service answered with status ${res.status}.` };
      }
    } catch (err) {
      if (isAbort(err)) throw err;
      if (err instanceof DataServiceError && err.message.includes('took too long')) return busyOutcome();
      // Helper not reachable (for example blocked by the network): try the next helper.
      markSameOriginMissing();
    }
  }

  // 2. Direct official Bavarian height service (allowed from localhost and bayern.de origins).
  if (data === undefined) {
    try {
      const res = await requestWithTimeout(`${HEIGHT_API}/v1/elevation/list`, init, signal, 20000);
      if (!res.ok) {
        return res.status === 429 || res.status >= 500
          ? busyOutcome()
          : { ok: false, retryable: false, message: `The height service answered with status ${res.status}.` };
      }
      try {
        data = await readHeightJson(res);
      } catch {
        return { ok: false, retryable: false, message: 'The height service sent an unexpected answer.' };
      }
    } catch (err) {
      if (isAbort(err)) throw err;
      return {
        ok: false,
        retryable: false,
        message:
          err instanceof DataServiceError
            ? err.message
            : 'We could not reach the official service. Check your internet connection.',
      };
    }
  }

  return parseHeightData(data, coords.length);
}

/** Fetch one batch. Busy or timed-out batches are split in half and retried, then retried as-is. */
async function fetchHeightChunk(
  coords: Array<[number, number]>,
  signal: AbortSignal | undefined,
  depth = 0,
): Promise<Array<number | null>> {
  const outcome = await postHeightBatch(coords, signal);
  if (outcome.ok) return outcome.values;
  if (!outcome.retryable) throw new DataServiceError(outcome.message);

  if (coords.length > MIN_SPLIT_SIZE && depth < MAX_SPLIT_DEPTH) {
    await wait(80 + depth * 140, signal);
    const mid = Math.ceil(coords.length / 2);
    const left = await fetchHeightChunk(coords.slice(0, mid), signal, depth + 1);
    const right = await fetchHeightChunk(coords.slice(mid), signal, depth + 1);
    return left.concat(right);
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    await wait(350 * attempt + depth * 120, signal);
    const retry = await postHeightBatch(coords, signal);
    if (retry.ok) return retry.values;
    if (!retry.retryable) throw new DataServiceError(retry.message);
  }
  throw new DataServiceError('The official service is busy right now. Please try again in a moment.');
}

/** Fetch all heights with a small worker pool so the official service is not flooded. */
async function fetchHeightValues(
  coords: Array<[number, number]>,
  signal: AbortSignal | undefined,
): Promise<Array<number | null>> {
  const batches: Array<Array<[number, number]>> = [];
  for (let i = 0; i < coords.length; i += BATCH_SIZE) {
    batches.push(coords.slice(i, i + BATCH_SIZE));
  }
  const results: Array<Array<number | null> | undefined> = new Array(batches.length);
  let nextIndex = 0;
  let failure: unknown = null;

  const worker = async () => {
    while (failure == null) {
      const index = nextIndex++;
      if (index >= batches.length) return;
      try {
        results[index] = await fetchHeightChunk(batches[index], signal);
      } catch (err) {
        if (failure == null) failure = err;
        return;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(BATCH_WORKERS, batches.length) }, () => worker()));
  if (failure != null) throw failure;
  return (results as Array<Array<number | null>>).flat();
}

/** Smoothly extrapolate empty (non-Bavarian) grid cells from the nearest official heights. */
function fillMissingCells(values: Array<number | null>, n: number): {
  grid: Float32Array;
  validMask: Uint8Array;
  validCount: number;
} {
  const total = n * n;
  const grid = new Float32Array(total);
  const validMask = new Uint8Array(total);
  const filled = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  let validCount = 0;

  for (let k = 0; k < total; k++) {
    const v = values[k];
    if (v != null) {
      grid[k] = v;
      validMask[k] = 1;
      filled[k] = 1;
      validCount++;
      queue[tail++] = k;
    }
  }
  if (validCount === 0) return { grid, validMask, validCount };

  const neighbors = [-1, 1, -n, n];
  while (head < tail) {
    const k = queue[head++];
    const col = k % n;
    for (let d = 0; d < 4; d++) {
      const nk = k + neighbors[d];
      if (nk < 0 || nk >= total) continue;
      if (d === 0 && col === 0) continue;
      if (d === 1 && col === n - 1) continue;
      if (filled[nk]) continue;

      let sum = 0;
      let count = 0;
      const ncol = nk % n;
      for (let e = 0; e < 4; e++) {
        const ok = nk + neighbors[e];
        if (ok < 0 || ok >= total) continue;
        if (e === 0 && ncol === 0) continue;
        if (e === 1 && ncol === n - 1) continue;
        if (filled[ok]) {
          sum += grid[ok];
          count++;
        }
      }
      if (count > 0) {
        grid[nk] = sum / count;
        filled[nk] = 1;
        queue[tail++] = nk;
      }
    }
  }

  return { grid, validMask, validCount };
}

function gridCoord(bounds: GeoBounds, n: number, row: number, col: number): [number, number] {
  const e = bounds.minE + ((bounds.maxE - bounds.minE) * col) / (n - 1);
  const north = bounds.maxN - ((bounds.maxN - bounds.minN) * row) / (n - 1);
  return [Math.round(e * 100) / 100, Math.round(north * 100) / 100];
}

async function fetchHeightGrid(
  pin: UTM,
  viewE: number,
  viewN: number,
  halfMeters: number,
  signal: AbortSignal | undefined,
): Promise<HeightGridData> {
  const bounds: GeoBounds = {
    minE: viewE - halfMeters,
    maxE: viewE + halfMeters,
    minN: viewN - halfMeters,
    maxN: viewN + halfMeters,
    areaMeters: halfMeters * 2,
  };
  const n = GRID_N;
  const total = n * n;

  const coords: Array<[number, number]> = new Array(total + 1);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      coords[row * n + col] = gridCoord(bounds, n, row, col);
    }
  }
  // Append the exact selected point so the height at the pin does not depend on view offsets.
  coords[total] = [Math.round(pin.e * 100) / 100, Math.round(pin.n * 100) / 100];

  const results = await fetchHeightValues(coords, signal);
  const gridValues = results.slice(0, total);
  const pinValue = results[total];
  const centerIdx = ((n - 1) / 2) * n + ((n - 1) / 2);

  if (gridValues[centerIdx] == null) throw new OutsideBavariaError();

  let min = Infinity;
  let max = -Infinity;
  for (const v of gridValues) {
    if (v == null) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) throw new OutsideBavariaError();

  const { grid, validMask, validCount } = fillMissingCells(gridValues, n);

  return {
    n,
    grid,
    validMask,
    min,
    max,
    validRatio: validCount / total,
    bounds,
    viewCenterE: viewE,
    viewCenterN: viewN,
    pinUtmE: pin.e,
    pinUtmN: pin.n,
    pinHeight: pinValue,
    centerHeight: gridValues[centerIdx] as number,
    hasMissing: validCount < total,
    fetchedAt: Date.now(),
    contourInterval: niceContourInterval(max - min),
  };
}

function buildWmsUrl(base: string, layer: string, bounds: GeoBounds): string {
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetMap',
    LAYERS: layer,
    STYLES: '',
    CRS: 'EPSG:25832',
    BBOX: [bounds.minE, bounds.minN, bounds.maxE, bounds.maxN].map((v) => v.toFixed(2)).join(','),
    WIDTH: String(WMS_SIZE),
    HEIGHT: String(WMS_SIZE),
    // JPEG keeps the large, high-resolution images small and fast. The area outside Bavaria
    // is replaced with paper in terrainArt, using the official height coverage.
    FORMAT: 'image/jpeg',
    TRANSPARENT: 'FALSE',
  });
  return `${base}?${params.toString()}`;
}

async function fetchWmsBitmap(
  base: string,
  layer: string,
  bounds: GeoBounds,
  signal: AbortSignal | undefined,
): Promise<ImageBitmap | null> {
  try {
    const res = await requestWithTimeout(buildWmsUrl(base, layer, bounds), {}, signal, 28000);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.startsWith('image/')) return null;
    const blob = await res.blob();
    return await createImageBitmap(blob);
  } catch {
    return null;
  }
}

async function fetchTerrain(place: Place, area: AreaPreset, signal?: AbortSignal): Promise<TerrainPayload> {
  const pin = lonLatToUtm32(place.lon, place.lat);
  const half = AREA_HALF_METERS[area];
  const factor = half / 2000;
  const viewE = pin.e + (place.offsetE ?? 0) * factor;
  const viewN = pin.n + (place.offsetN ?? 0) * factor;
  const bounds: GeoBounds = {
    minE: viewE - half,
    maxE: viewE + half,
    minN: viewN - half,
    maxN: viewN + half,
    areaMeters: half * 2,
  };

  // Images never reject; if one fails the terrain still loads with height colors.
  const dopPromise = fetchWmsBitmap(WMS_DOP20, 'by_dop20c', bounds, signal);
  const reliefPromise = fetchWmsBitmap(WMS_RELIEF, 'by_relief_schraeglicht', bounds, signal);
  // Close-up views show the Uraufnahme parcel maps; wider views show the Positionsblätter.
  const historicLayer = area === 'close' ? 'by_uraufnahme' : 'by_histkarten';
  const historicPromise = fetchWmsBitmap(WMS_HISTORIC, historicLayer, bounds, signal);

  const heights = await fetchHeightGrid(pin, viewE, viewN, half, signal);
  const [dop, relief, historic] = await Promise.all([dopPromise, reliefPromise, historicPromise]);

  if (signal?.aborted) {
    dop?.close();
    relief?.close();
    historic?.close();
    throw new DOMException('Aborted', 'AbortError');
  }

  const hasAerial = !!dop;
  const hasRelief = !!relief;
  const hasHistoric = !!historic;
  const textures = buildTerrainTextures(heights, dop, relief, historic);
  dop?.close();
  relief?.close();
  historic?.close();

  return {
    key: '',
    placeKey: placeIdentity(place),
    area,
    heights,
    textures,
    hasAerial,
    hasRelief,
    hasHistoric,
  };
}

/** Load official terrain heights and imagery. Results for recent views are cached in memory. */
export async function loadTerrain(
  place: Place,
  area: AreaPreset,
  signal?: AbortSignal,
): Promise<TerrainPayload> {
  const key = placeFetchKey(place, area);
  const cached = terrainCache.get(key);
  if (cached) {
    terrainCache.delete(key);
    terrainCache.set(key, cached);
    return cached;
  }

  const payload = await fetchTerrain(place, area, signal);
  payload.key = key;
  terrainCache.set(key, payload);
  while (terrainCache.size > MAX_CACHE) {
    const oldestKey = terrainCache.keys().next().value as string | undefined;
    if (oldestKey === undefined) break;
    terrainCache.delete(oldestKey);
  }
  return payload;
}

/** Exposed for a precise "does Bavaria cover this spot?" check when needed. */
export async function fetchSingleHeight(lat: number, lon: number, signal?: AbortSignal): Promise<number | null> {
  try {
    const url = `${HEIGHT_API}/v1/elevation/coord/4326/${lon.toFixed(6)}/${lat.toFixed(6)}`;
    const res = await requestWithTimeout(url, {}, signal, 12000);
    if (!res.ok) return null;
    const data = (await res.json()) as { coords?: Array<[number, number, number | null]> };
    const value = data.coords?.[0]?.[2];
    return typeof value === 'number' ? value : null;
  } catch (err) {
    if (isAbort(err)) throw err;
    return null;
  }
}
