import type {
  AreaPreset,
  GeoBounds,
  HeightBox,
  HeightGridData,
  MonumentInfo,
  Place,
  SurfaceDetail,
  TerrainPayload,
  TerrainProgress,
  TerrainSurface,
  TerrainTextures,
  UTM,
} from '../types';
import { AREA_HALF_METERS } from '../types';
import { placeFetchKey, placeIdentity } from './format';
import { lonLatToUtm32 } from './geo';
import { niceContourInterval } from './palette';
import {
  COMPACT_TEXTURES,
  DETAIL_TILE_PX,
  DETAIL_TILES,
  QUICK_TEXTURE_PX,
  TEXTURE_SIZE,
  buildAerialTexture,
  buildBaseCanvas,
  buildHeightsTexture,
  buildHistoricTexture,
  buildLidarTexture,
  buildTileCanvas,
} from './terrainArt';
import { getArea, putArea, type AreaRecord } from './areaCache';
import { areaColorsBlob } from './areaImages';

const HEIGHT_API = 'https://geoservices.bayern.de/bvvapi/od/hoehen';
// Same-origin helper (Vite dev/preview server, Cloudflare Pages Function, or any own host).
const HEIGHT_PROXY = '/api/elevation/list';
// Public helper that ships with the online demo, so a plain static host also works.
const HEIGHT_HOSTED_HELPER = 'https://gipfelblick-elevation.nick-pressler.workers.dev/api/elevation/list';
const HEIGHT_HELPERS = [HEIGHT_PROXY, HEIGHT_HOSTED_HELPER];
export const WMS_DOP20 = 'https://geoservices.bayern.de/od/wms/dop/v1/dop20';
export const WMS_RELIEF = 'https://geoservices.bayern.de/od/wms/dgm/v1/relief';
export const WMS_HISTORIC = 'https://geoservices.bayern.de/od/wms/hist/v1/histkarten';
// Official monument layers: Bodendenkmäler from the BLfD and Naturdenkmäler from the LfU.
export const WMS_BODENDENKMAL = 'https://geoservices.bayern.de/od/wms/gdi/v1/denkmal';
export const WMS_NATURDENKMAL = 'https://www.lfu.bayern.de/gdi/wms/natur/schutzgebiete';
export const LAYER_BODENDENKMAL = 'bodendenkmalO';
export const LAYERS_NATURDENKMAL = 'naturdenkmal_flaechig,naturdenkmal_punktfoermig';

export const GRID_N = 97;
// Measured against the official service: 500-point batches with 10 in flight return
// a full 97×97 3D grid in two rounds (~1.5 s) without upstream errors; 12 in flight
// caused occasional fast 5xx answers.
const BATCH_SIZE = 500;
const BATCH_WORKERS = 10;
const MIN_SPLIT_SIZE = 100;
const MAX_SPLIT_DEPTH = 4;
// First 3D land arrives from a 17 × 17 grid plus the pin (290 points: one 500-point batch).
// The full 97 × 97 grid then fills in around it, nearest the middle first. The coarse points
// are a subset of the full grid, so no spot is asked for twice.
const COARSE_STEP = 6;
// The quick first image is 512 px; sharp 1024 px tiles follow, eight at a time.
const DETAIL_WORKERS = 8;
// Height colours and downloads use one image of this size: 2048 px on larger screens,
// 1536 px on phones.
const WMS_SIZE = TEXTURE_SIZE;
// Each payload holds several large textures, so keep only a small memory cache.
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
const monumentOverlayCache = new Map<string, HTMLCanvasElement>();
const MAX_MONUMENT_OVERLAYS = 3;
const pointHeightCache = new Map<string, number | null>();
const monumentInfoCache = new Map<string, { features: MonumentInfo[]; ok: boolean }>();
const MAX_MONUMENT_INFO_CACHE = 60;
// Images of downloaded areas, kept in memory so switching surfaces needs no network.
const offlineImages = new Map<string, AreaRecord['images']>();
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

/**
 * Fetch one batch. A busy answer gets one quick retry of the same batch, then the batch is
 * split in half (both halves in parallel) and retried, so a single upstream hiccup stays fast.
 */
async function fetchHeightChunk(
  coords: Array<[number, number]>,
  signal: AbortSignal | undefined,
  depth = 0,
): Promise<Array<number | null>> {
  const outcome = await postHeightBatch(coords, signal);
  if (outcome.ok) return outcome.values;
  if (!outcome.retryable) throw new DataServiceError(outcome.message);

  // Most busy answers are brief upstream hiccups: try the same batch once more first.
  if (depth === 0 || coords.length <= MIN_SPLIT_SIZE) {
    await wait(140, signal);
    const retry = await postHeightBatch(coords, signal);
    if (retry.ok) return retry.values;
    if (!retry.retryable) throw new DataServiceError(retry.message);
  }

  if (coords.length > MIN_SPLIT_SIZE && depth < MAX_SPLIT_DEPTH) {
    if (depth > 0) await wait(80 + depth * 120, signal);
    const mid = Math.ceil(coords.length / 2);
    const [left, right] = await Promise.all([
      fetchHeightChunk(coords.slice(0, mid), signal, depth + 1),
      fetchHeightChunk(coords.slice(mid), signal, depth + 1),
    ]);
    return left.concat(right);
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    await wait(320 * attempt, signal);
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

function makeHeightGridFromValues(
  bounds: GeoBounds,
  n: number,
  values: Array<number | null>,
  viewE: number,
  viewN: number,
  pin: UTM,
  pinValue: number | null,
): HeightGridData {
  const total = n * n;
  const centerIdx = ((n - 1) / 2) * n + ((n - 1) / 2);
  if (values[centerIdx] == null) throw new OutsideBavariaError();

  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v == null) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) throw new OutsideBavariaError();

  const { grid, validMask, validCount } = fillMissingCells(values, n);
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
    centerHeight: values[centerIdx] as number,
    hasMissing: validCount < total,
    fetchedAt: Date.now(),
    contourInterval: niceContourInterval(max - min),
  };
}

async function fetchHeightGrid(
  pin: UTM,
  viewE: number,
  viewN: number,
  halfMeters: number,
  signal: AbortSignal | undefined,
  onCoarse?: (coarse: HeightGridData) => void,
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
  const pinCoord: [number, number] = [Math.round(pin.e * 100) / 100, Math.round(pin.n * 100) / 100];

  if (!onCoarse || COARSE_STEP <= 1 || (n - 1) % COARSE_STEP !== 0) {
    const coords: Array<[number, number]> = new Array(total + 1);
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        coords[row * n + col] = gridCoord(bounds, n, row, col);
      }
    }
    // Append the exact selected point so the height at the pin does not depend on view offsets.
    coords[total] = pinCoord;
    const results = await fetchHeightValues(coords, signal);
    return makeHeightGridFromValues(bounds, n, results.slice(0, total), viewE, viewN, pin, results[total]);
  }

  // Compute the full grid spots once, so the coarse and fine passes use the same points.
  const fullCoords: Array<[number, number]> = new Array(total);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      fullCoords[row * n + col] = gridCoord(bounds, n, row, col);
    }
  }

  interface GridEntry {
    target: number;
    coord: [number, number];
  }
  interface GridBatch {
    coords: Array<[number, number]>;
    targets: number[];
  }
  const batches: GridBatch[] = [];
  const addBatches = (entries: GridEntry[]) => {
    for (let i = 0; i < entries.length; i += BATCH_SIZE) {
      const part = entries.slice(i, i + BATCH_SIZE);
      batches.push({ coords: part.map((e) => e.coord), targets: part.map((e) => e.target) });
    }
  };

  // Coarse grid points: every COARSE_STEP-th row and column of the full grid, plus the pin.
  const coarseEntries: GridEntry[] = [];
  const coarseSet = new Set<number>();
  for (let row = 0; row < n; row += COARSE_STEP) {
    for (let col = 0; col < n; col += COARSE_STEP) {
      const idx = row * n + col;
      coarseSet.add(idx);
      coarseEntries.push({ target: idx, coord: fullCoords[idx] });
    }
  }
  coarseEntries.push({ target: -1, coord: pinCoord });
  addBatches(coarseEntries);
  const coarseBatchCount = Math.ceil(coarseEntries.length / BATCH_SIZE);
  const coarseN = (n - 1) / COARSE_STEP + 1;

  // The remaining grid points, nearest the middle first so the centre sharpens first.
  const mid = (n - 1) / 2;
  const rest: Array<GridEntry & { order: number }> = [];
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const idx = row * n + col;
      if (coarseSet.has(idx)) continue;
      const ring = Math.max(Math.abs(row - mid), Math.abs(col - mid));
      rest.push({ target: idx, coord: fullCoords[idx], order: ring * total + idx });
    }
  }
  rest.sort((a, b) => a.order - b.order);
  addBatches(rest);

  const fullValues: Array<number | null> = new Array(total).fill(null);
  const batchResults: Array<Array<number | null> | undefined> = new Array(batches.length);
  let pinValue: number | null = null;
  let next = 0;
  let failure: unknown = null;
  let coarseDone = 0;
  let coarseSent = false;

  const worker = async (): Promise<void> => {
    while (failure == null) {
      const index = next++;
      if (index >= batches.length) return;
      const batch = batches[index];
      try {
        const values = await fetchHeightChunk(batch.coords, signal);
        if (failure != null) return;
        batchResults[index] = values;
        for (let k = 0; k < batch.targets.length; k++) {
          const target = batch.targets[k];
          if (target === -1) pinValue = values[k];
          else fullValues[target] = values[k];
        }
        if (index < coarseBatchCount) {
          coarseDone++;
          if (coarseDone === coarseBatchCount && !coarseSent) {
            coarseSent = true;
            const coarseValues: Array<number | null> = [];
            for (let b = 0; b < coarseBatchCount; b++) {
              const part = batchResults[b];
              if (part) coarseValues.push(...part);
            }
            const coarse = makeHeightGridFromValues(
              bounds,
              coarseN,
              coarseValues.slice(0, coarseN * coarseN),
              viewE,
              viewN,
              pin,
              coarseValues[coarseN * coarseN] ?? pinValue,
            );
            onCoarse?.(coarse);
          }
        }
      } catch (err) {
        if (failure == null) failure = err;
        return;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(BATCH_WORKERS, batches.length) }, () => worker()));
  if (failure != null) throw failure;
  return makeHeightGridFromValues(bounds, n, fullValues, viewE, viewN, pin, pinValue);
}

/** A 97×97 height grid for the visible map bounds, for the height colour overlay. */
export async function fetchHeightGridForBounds(
  bounds: HeightBox['bounds'],
  n: number,
  signal?: AbortSignal,
): Promise<HeightBox> {
  const corners = [
    lonLatToUtm32(bounds.west, bounds.south),
    lonLatToUtm32(bounds.east, bounds.south),
    lonLatToUtm32(bounds.west, bounds.north),
    lonLatToUtm32(bounds.east, bounds.north),
  ];
  let minE = Infinity;
  let maxE = -Infinity;
  let minN = Infinity;
  let maxN = -Infinity;
  for (const c of corners) {
    if (c.e < minE) minE = c.e;
    if (c.e > maxE) maxE = c.e;
    if (c.n < minN) minN = c.n;
    if (c.n > maxN) maxN = c.n;
  }
  const total = n * n;
  const coords: Array<[number, number]> = new Array(total);
  for (let row = 0; row < n; row++) {
    const northing = maxN - ((maxN - minN) * row) / (n - 1);
    for (let col = 0; col < n; col++) {
      const easting = minE + ((maxE - minE) * col) / (n - 1);
      coords[row * n + col] = [Math.round(easting * 100) / 100, Math.round(northing * 100) / 100];
    }
  }

  const values = await fetchHeightValues(coords, signal);
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v == null) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    min = 0;
    max = 0;
  }
  const { grid, validMask, validCount } = fillMissingCells(values, n);
  return {
    n,
    grid,
    validMask,
    validCount,
    min,
    max,
    bounds,
  };
}

type WmsFormat = 'jpeg' | 'png';

function buildWmsUrl(
  base: string,
  layer: string,
  bounds: GeoBounds,
  size = WMS_SIZE,
  format: WmsFormat = 'jpeg',
): string {
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetMap',
    LAYERS: layer,
    STYLES: '',
    CRS: 'EPSG:25832',
    BBOX: [bounds.minE, bounds.minN, bounds.maxE, bounds.maxN].map((v) => v.toFixed(2)).join(','),
    WIDTH: String(size),
    HEIGHT: String(size),
    // JPEG keeps the large, high-resolution images small and fast. The area outside Bavaria
    // is replaced with paper in terrainArt, using the official height coverage. Transparent
    // PNG is used for the monument overlays, which sit on top of any surface.
    FORMAT: format === 'png' ? 'image/png' : 'image/jpeg',
    TRANSPARENT: format === 'png' ? 'TRUE' : 'FALSE',
  });
  return `${base}?${params.toString()}`;
}

async function fetchWmsBlob(
  base: string,
  layer: string,
  bounds: GeoBounds,
  signal: AbortSignal | undefined,
  size = WMS_SIZE,
  format: WmsFormat = 'jpeg',
): Promise<Blob | null> {
  try {
    const res = await requestWithTimeout(buildWmsUrl(base, layer, bounds, size, format), {}, signal, 28000);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.startsWith('image/')) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

async function fetchWmsBitmap(
  base: string,
  layer: string,
  bounds: GeoBounds,
  signal: AbortSignal | undefined,
  size = WMS_SIZE,
  format: WmsFormat = 'jpeg',
): Promise<ImageBitmap | null> {
  const blob = await fetchWmsBlob(base, layer, bounds, signal, size, format);
  if (!blob) return null;
  try {
    return await createImageBitmap(blob);
  } catch {
    return null;
  }
}

/**
 * One transparent overlay image for the 3D land: the official Bodendenkmäler and
 * Naturdenkmäler WMS images over the same area, drawn on one canvas. Height colours and
 * sharp tiles stay untouched, so the layer can be switched on and off at any time.
 */
export async function fetchMonumentOverlay(
  bounds: GeoBounds,
  signal?: AbortSignal,
): Promise<HTMLCanvasElement | null> {
  const key = [bounds.minE, bounds.minN, bounds.maxE, bounds.maxN].map((v) => v.toFixed(2)).join('|');
  const cached = monumentOverlayCache.get(key);
  if (cached) {
    monumentOverlayCache.delete(key);
    monumentOverlayCache.set(key, cached);
    return cached;
  }

  // The nature layer draws small point symbols at a fixed pixel size. Ask for a smaller
  // image and scale it up, so the yellow marks stay easy to see on the 3D land.
  const size = TEXTURE_SIZE;
  const naturSize = 768;
  const [boden, natur] = await Promise.all([
    fetchWmsBitmap(WMS_BODENDENKMAL, LAYER_BODENDENKMAL, bounds, signal, size, 'png'),
    fetchWmsBitmap(WMS_NATURDENKMAL, LAYERS_NATURDENKMAL, bounds, signal, naturSize, 'png'),
  ]);
  if (signal?.aborted) {
    boden?.close();
    natur?.close();
    return null;
  }
  if (!boden && !natur) return null;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    boden?.close();
    natur?.close();
    return null;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (boden) {
    ctx.drawImage(boden, 0, 0, size, size);
    boden.close();
  }
  if (natur) {
    ctx.drawImage(natur, 0, 0, size, size);
    natur.close();
  }

  monumentOverlayCache.set(key, canvas);
  while (monumentOverlayCache.size > MAX_MONUMENT_OVERLAYS) {
    const oldestKey = monumentOverlayCache.keys().next().value as string | undefined;
    if (oldestKey === undefined) break;
    monumentOverlayCache.delete(oldestKey);
  }
  return canvas;
}

type ImageSurface = 'aerial' | 'lidar' | 'historic';

function imageSpecFor(surface: ImageSurface, area: AreaPreset): { base: string; layer: string } {
  if (surface === 'aerial') return { base: WMS_DOP20, layer: 'by_dop20c' };
  if (surface === 'lidar') return { base: WMS_RELIEF, layer: 'by_relief_schraeglicht' };
  return { base: WMS_HISTORIC, layer: historicLayerFor(area) };
}

/** One small, quick 512 px image of the whole area: the 3D land shows it while sharp tiles load. */
async function fetchDetailBase(
  surface: ImageSurface,
  area: AreaPreset,
  bounds: GeoBounds,
  signal: AbortSignal | undefined,
): Promise<ImageBitmap | null> {
  const spec = imageSpecFor(surface, area);
  let bitmap = await fetchWmsBitmap(spec.base, spec.layer, bounds, signal, QUICK_TEXTURE_PX);
  if (!bitmap && !signal?.aborted) {
    bitmap = await fetchWmsBitmap(spec.base, spec.layer, bounds, signal, QUICK_TEXTURE_PX);
  }
  return bitmap;
}

/** Official hillshade image at one size, with one quick retry. */
async function fetchReliefBitmap(
  bounds: GeoBounds,
  signal: AbortSignal | undefined,
  size: number,
): Promise<ImageBitmap | null> {
  let bitmap = await fetchWmsBitmap(WMS_RELIEF, 'by_relief_schraeglicht', bounds, signal, size);
  if (!bitmap && !signal?.aborted) {
    bitmap = await fetchWmsBitmap(WMS_RELIEF, 'by_relief_schraeglicht', bounds, signal, size);
  }
  return bitmap;
}

/**
 * Fetch the sharp tiles of one photo surface (1024 px each). Tiles near the middle of the area
 * are asked for first; the outer edge and corner tiles come last, so the land you look at gets
 * sharp first. Returns true when at least one tile was drawn.
 */
async function startDetailTiles(opts: {
  surface: ImageSurface;
  area: AreaPreset;
  bounds: GeoBounds;
  heights: HeightGridData;
  detail: SurfaceDetail;
  signal: AbortSignal | undefined;
  onTile: () => void;
}): Promise<boolean> {
  const { surface, area, bounds, heights, detail, signal, onTile } = opts;
  const spec = imageSpecFor(surface, area);
  const blankWhite = surface === 'historic';
  const tiles = DETAIL_TILES;
  const order: Array<{ col: number; row: number; d: number }> = [];
  for (let row = 0; row < tiles; row++) {
    for (let col = 0; col < tiles; col++) {
      const dx = col + 0.5 - tiles / 2;
      const dy = row + 0.5 - tiles / 2;
      order.push({ col, row, d: dx * dx + dy * dy });
    }
  }
  order.sort((a, b) => a.d - b.d || a.row - b.row || a.col - b.col);
  const width = bounds.maxE - bounds.minE;
  const height = bounds.maxN - bounds.minN;
  let next = 0;
  let any = false;

  const worker = async (): Promise<void> => {
    for (;;) {
      if (signal?.aborted) return;
      const index = next++;
      if (index >= order.length) return;
      const { col, row } = order[index];
      const tileBounds: GeoBounds = {
        minE: bounds.minE + (width * col) / tiles,
        maxE: bounds.minE + (width * (col + 1)) / tiles,
        minN: bounds.minN + (height * (tiles - 1 - row)) / tiles,
        maxN: bounds.minN + (height * (tiles - row)) / tiles,
        areaMeters: bounds.areaMeters / tiles,
      };
      let bitmap = await fetchWmsBitmap(spec.base, spec.layer, tileBounds, signal, DETAIL_TILE_PX);
      if (!bitmap && !signal?.aborted) {
        bitmap = await fetchWmsBitmap(spec.base, spec.layer, tileBounds, signal, DETAIL_TILE_PX);
      }
      if (!bitmap) continue;
      if (signal?.aborted) {
        bitmap.close();
        return;
      }
      const tileCanvas = buildTileCanvas(heights, bitmap, col, row, blankWhite);
      bitmap.close();
      detail.tiles.push({ col, row, canvas: tileCanvas });
      any = true;
      onTile();
    }
  };
  await Promise.all(Array.from({ length: Math.min(DETAIL_WORKERS, order.length) }, () => worker()));
  return any;
}

/** Build one whole-area 3D texture from the current heights and the best image so far. */
function buildSurfaceTexture(
  surface: TerrainSurface,
  heights: HeightGridData,
  bitmap: ImageBitmap | null,
): HTMLCanvasElement | null {
  if (surface === 'aerial') return bitmap ? buildAerialTexture(heights, bitmap) : null;
  if (surface === 'historic') return bitmap ? buildHistoricTexture(heights, bitmap) : null;
  if (surface === 'lidar') return bitmap ? buildLidarTexture(heights, bitmap) : null;
  return buildHeightsTexture(heights, bitmap);
}

function boundsForArea(place: Place, area: AreaPreset): { pin: UTM; bounds: GeoBounds; half: number; viewE: number; viewN: number } {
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
  return { pin, bounds, half, viewE, viewN };
}

function historicLayerFor(area: AreaPreset): string {
  // Close-up views show the Uraufnahme parcel maps; wider views show the Positionsblätter.
  return area === 'close' ? 'by_uraufnahme' : 'by_histkarten';
}

function abortedError(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

async function fetchTerrain(
  place: Place,
  area: AreaPreset,
  surface: TerrainSurface,
  signal?: AbortSignal,
  onProgress?: TerrainProgress,
): Promise<TerrainPayload> {
  const { pin, bounds, half, viewE, viewN } = boundsForArea(place, area);
  const placeKey = placeIdentity(place);
  const cacheKey = placeFetchKey(place, area);

  // Heights arrive in two steps: a 17 × 17 grid first (one helper request), then the
  // full 97 × 97 grid fills in around it, nearest the middle first.
  let coarseNotified = false;
  let resolveCoarse!: (value: HeightGridData | null) => void;
  const coarseReady = new Promise<HeightGridData | null>((resolve) => {
    resolveCoarse = resolve;
  });
  const heightsPromise = fetchHeightGrid(pin, viewE, viewN, half, signal, (coarse) => {
    coarseNotified = true;
    resolveCoarse(coarse);
  });
  heightsPromise.catch(() => {
    if (!coarseNotified) resolveCoarse(null);
  });

  if (surface === 'heights') {
    // Height colours: quick low-res hillshade over the coarse grid first, then the sharp
    // hillshade at TEXTURE_SIZE, while the full height grid fills in.
    const [coarse, quick] = await Promise.all([
      coarseReady,
      fetchReliefBitmap(bounds, signal, QUICK_TEXTURE_PX),
    ]);
    if (signal?.aborted) {
      quick?.close();
      throw abortedError();
    }
    if (!coarse) {
      quick?.close();
      await heightsPromise;
      throw new DataServiceError('The height service did not send any heights.');
    }

    const payload: TerrainPayload = {
      placeKey,
      cacheKey,
      area,
      heights: coarse,
      textures: {},
      surfaceFailed: {},
    };
    const sharpBox: { current: ImageBitmap | null } = { current: null };
    const build = () => {
      payload.textures.heights = buildHeightsTexture(payload.heights, sharpBox.current ?? quick);
    };
    build();
    onProgress?.(payload, 'first');

    const sharpPromise = fetchReliefBitmap(bounds, signal, TEXTURE_SIZE)
      .then((bitmap) => {
        if (signal?.aborted) {
          bitmap?.close();
          return;
        }
        if (!bitmap) return;
        sharpBox.current = bitmap;
        build();
        if (!signal?.aborted) onProgress?.(payload, 'texture');
      })
      .catch(() => undefined);

    // Fill in the full height grid; keep the coarse land if it fails.
    let full: HeightGridData | null = null;
    try {
      full = await heightsPromise;
    } catch (err) {
      if (signal?.aborted || isAbort(err)) {
        await sharpPromise;
        sharpBox.current?.close();
        quick?.close();
        throw err;
      }
    }
    if (full && !signal?.aborted) {
      payload.heights = full;
      build();
      onProgress?.(payload, 'refine');
    }
    await sharpPromise;
    if (signal?.aborted) {
      sharpBox.current?.close();
      quick?.close();
      throw abortedError();
    }
    sharpBox.current?.close();
    quick?.close();
    return payload;
  }

  // A photo surface: quick low-res base first, then sharp tiles from the middle outwards.
  const basePromise = fetchDetailBase(surface, area, bounds, signal);
  const [coarse, baseBitmap] = await Promise.all([coarseReady, basePromise]);
  if (signal?.aborted) {
    baseBitmap?.close();
    throw abortedError();
  }
  if (!coarse) {
    baseBitmap?.close();
    await heightsPromise;
    throw new DataServiceError('The height service did not send any heights.');
  }
  const hadBase = !!baseBitmap;
  const blankWhite = surface === 'historic';
  const baseCanvas = buildBaseCanvas(coarse, baseBitmap ?? null, blankWhite);
  baseBitmap?.close();
  const detail: SurfaceDetail = { base: baseCanvas, tiles: [] };
  const payload: TerrainPayload = {
    placeKey,
    cacheKey,
    area,
    heights: coarse,
    textures: {},
    details: { [surface]: detail },
    surfaceFailed: {},
  };
  payload.textures[surface] = baseCanvas;
  onProgress?.(payload, 'first');

  const tilesPromise = startDetailTiles({
    surface,
    area,
    bounds,
    heights: coarse,
    detail,
    signal,
    onTile: () => {
      if (!signal?.aborted) onProgress?.(payload, 'texture');
    },
  });

  // Fill in the full height grid while the tiles load; keep the coarse land if it fails.
  let fullHeights: HeightGridData | null = null;
  try {
    fullHeights = await heightsPromise;
  } catch (err) {
    if (signal?.aborted || isAbort(err)) {
      await tilesPromise.catch(() => false);
      throw err;
    }
  }
  if (fullHeights && !signal?.aborted) {
    payload.heights = fullHeights;
    onProgress?.(payload, 'refine');
  }
  const anyTile = await tilesPromise.catch(() => false);
  if (signal?.aborted) throw abortedError();
  if (!hadBase && !anyTile) {
    // Neither the base nor any sharp tile arrived: let the app fall back to height colours.
    delete payload.textures[surface];
    if (payload.details) delete payload.details[surface];
    payload.surfaceFailed = { [surface]: true };
    onProgress?.(payload, 'refine');
  }
  return payload;
}

function rememberTerrain(key: string, payload: TerrainPayload): void {
  terrainCache.set(key, payload);
  while (terrainCache.size > MAX_CACHE) {
    const oldestKey = terrainCache.keys().next().value as string | undefined;
    if (oldestKey === undefined) break;
    terrainCache.delete(oldestKey);
  }
}

async function bitmapFromBlob(blob: Blob | null | undefined): Promise<ImageBitmap | null> {
  if (!blob) return null;
  try {
    return await createImageBitmap(blob);
  } catch {
    return null;
  }
}

/** Build a terrain payload from a downloaded area: official heights plus the image of one surface. */
async function payloadFromDownload(
  key: string,
  record: AreaRecord,
  surface: TerrainSurface,
  signal?: AbortSignal,
): Promise<TerrainPayload> {
  const heights = record.heights;
  const textures: TerrainTextures = {};
  const surfaceFailed: Partial<Record<TerrainSurface, boolean>> = {};
  const relief =
    surface === 'lidar' || surface === 'heights' ? await bitmapFromBlob(record.images.lidar) : null;
  if (surface === 'aerial') {
    const dop = await bitmapFromBlob(record.images.aerial);
    if (signal?.aborted) {
      dop?.close();
      relief?.close();
      throw new DOMException('Aborted', 'AbortError');
    }
    if (dop) textures.aerial = buildAerialTexture(heights, dop);
    else surfaceFailed.aerial = true;
    dop?.close();
  } else if (surface === 'lidar') {
    if (relief) textures.lidar = buildLidarTexture(heights, relief);
    else surfaceFailed.lidar = true;
  } else if (surface === 'historic') {
    const hist = await bitmapFromBlob(record.images.historic);
    if (signal?.aborted) {
      hist?.close();
      throw new DOMException('Aborted', 'AbortError');
    }
    if (hist) textures.historic = buildHistoricTexture(heights, hist);
    else surfaceFailed.historic = true;
    hist?.close();
  } else {
    if (signal?.aborted) {
      relief?.close();
      throw new DOMException('Aborted', 'AbortError');
    }
    textures.heights = buildHeightsTexture(heights, relief ?? null);
  }
  relief?.close();
  return {
    placeKey: record.placeKey,
    cacheKey: key,
    downloaded: true,
    area: record.area,
    heights,
    textures,
    surfaceFailed,
  };
}

/** Load official terrain heights and the image for the selected surface. Results are cached. */
export async function loadTerrain(
  place: Place,
  area: AreaPreset,
  surface: TerrainSurface,
  signal?: AbortSignal,
  onProgress?: TerrainProgress,
): Promise<TerrainPayload> {
  const key = placeFetchKey(place, area);
  const cached = terrainCache.get(key);
  if (cached) {
    terrainCache.delete(key);
    terrainCache.set(key, cached);
    return cached;
  }

  // A downloaded area opens without any network request.
  const record = await getArea(key);
  if (signal?.aborted) throw abortedError();
  if (record) {
    offlineImages.set(key, record.images);
    const offline = await payloadFromDownload(key, record, surface, signal);
    rememberTerrain(key, offline);
    return offline;
  }

  const payload = await fetchTerrain(place, area, surface, signal, onProgress);
  if (signal?.aborted) throw abortedError();
  rememberTerrain(key, payload);
  return payload;
}

/**
 * Fetch one surface for a terrain that is already loaded, and build its texture.
 * Returns false only when a base surface image cannot be fetched.
 * Height colours always succeed: the official hillshade is optional for them.
 */
export async function ensureSurface(
  terrain: TerrainPayload,
  surface: TerrainSurface,
  signal?: AbortSignal,
  onTexture?: () => void,
): Promise<boolean> {
  if (terrain.textures[surface]) return true;
  if (terrain.surfaceFailed?.[surface]) return false;

  const { heights } = terrain;
  const saved = terrain.cacheKey ? offlineImages.get(terrain.cacheKey) : undefined;

  // A downloaded section keeps its stored image: build the texture from it, with no network.
  const savedBlob =
    surface === 'aerial'
      ? saved?.aerial
      : surface === 'historic'
        ? saved?.historic
        : saved?.lidar;
  if (savedBlob) {
    const bitmap = await bitmapFromBlob(savedBlob);
    if (signal?.aborted) {
      bitmap?.close();
      return false;
    }
    if (bitmap) {
      const canvas = buildSurfaceTexture(surface, heights, bitmap);
      bitmap.close();
      if (canvas) {
        terrain.textures[surface] = canvas;
        onTexture?.();
        return true;
      }
    }
  }

  if (surface === 'heights') {
    // Height colours: a quick 512 px hillshade builds the texture at once, then the sharp
    // hillshade at TEXTURE_SIZE replaces it in the same texture slot.
    const quick = await fetchReliefBitmap(heights.bounds, signal, QUICK_TEXTURE_PX);
    if (signal?.aborted) {
      quick?.close();
      return false;
    }
    const sharpBox: { current: ImageBitmap | null } = { current: null };
    const build = () => {
      terrain.textures.heights = buildHeightsTexture(heights, sharpBox.current ?? quick);
    };
    build();
    onTexture?.();
    const sharpPromise = fetchReliefBitmap(heights.bounds, signal, TEXTURE_SIZE)
      .then((bitmap) => {
        if (signal?.aborted) {
          bitmap?.close();
          return;
        }
        if (!bitmap) return;
        sharpBox.current = bitmap;
        build();
        if (!signal?.aborted) onTexture?.();
      })
      .catch(() => undefined);
    await sharpPromise;
    if (signal?.aborted) {
      sharpBox.current?.close();
      quick?.close();
      return false;
    }
    sharpBox.current?.close();
    quick?.close();
    return true;
  }

  // Photo surfaces: a quick 512 px base first, then sharp 1024 px tiles from the middle outwards.
  const base = await fetchDetailBase(surface, terrain.area, heights.bounds, signal);
  if (signal?.aborted) {
    base?.close();
    return false;
  }
  if (!base) {
    if (!signal?.aborted) {
      terrain.surfaceFailed = { ...(terrain.surfaceFailed ?? {}), [surface]: true };
    }
    return false;
  }
  const baseCanvas = buildBaseCanvas(heights, base, surface === 'historic');
  base.close();
  const detail: SurfaceDetail = { base: baseCanvas, tiles: [] };
  terrain.details = { ...(terrain.details ?? {}), [surface]: detail };
  terrain.textures[surface] = baseCanvas;
  onTexture?.();
  await startDetailTiles({
    surface,
    area: terrain.area,
    bounds: heights.bounds,
    heights,
    detail,
    signal,
    onTile: () => {
      if (!signal?.aborted) onTexture?.();
    },
  });
  if (signal?.aborted) return false;
  return true;
}

/**
 * Download one map section for fast rendering later: the official heights and the images of
 * every surface, kept in this browser. Downloaded areas also work offline.
 */
export async function downloadArea(place: Place, area: AreaPreset, signal?: AbortSignal): Promise<void> {
  const { pin, bounds, half, viewE, viewN } = boundsForArea(place, area);
  const layer = historicLayerFor(area);
  const [heights, aerial, lidar, historic] = await Promise.all([
    fetchHeightGrid(pin, viewE, viewN, half, signal),
    fetchWmsBlob(WMS_DOP20, 'by_dop20c', bounds, signal),
    fetchWmsBlob(WMS_RELIEF, 'by_relief_schraeglicht', bounds, signal),
    fetchWmsBlob(WMS_HISTORIC, layer, bounds, signal),
  ]);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (!aerial || !lidar || !historic) {
    throw new DataServiceError('The official map service did not send all images. Please try again in a moment.');
  }
  // Height colours for the 2D map are built here from the official heights, so they open
  // without the height service later and work offline.
  const colors = await areaColorsBlob(heights);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const key = placeFetchKey(place, area);
  const record: AreaRecord = {
    key,
    placeKey: placeIdentity(place),
    label: place.name,
    savedAt: Date.now(),
    area,
    heights,
    images: { aerial, lidar, historic, colors },
  };
  const ok = await putArea(record);
  if (!ok) {
    throw new DataServiceError('This browser could not store the downloaded area. Free some browser space and try again.');
  }
  offlineImages.set(key, record.images);
  // A payload cached in memory may lack some surfaces; the next open reads the download.
  terrainCache.delete(key);
}

/** Official heights at a list of WGS84 points in one request (used by the measure tool). */
export async function fetchHeightsAt(
  points: Array<{ lat: number; lon: number }>,
  signal?: AbortSignal,
): Promise<Array<number | null>> {
  if (points.length === 0) return [];
  const coords: Array<[number, number]> = points.map((p) => {
    const u = lonLatToUtm32(p.lon, p.lat);
    return [Math.round(u.e * 100) / 100, Math.round(u.n * 100) / 100];
  });
  return fetchHeightValues(coords, signal);
}

/** Read the official height at one spot (a single small helper request, about a second). */
export async function fetchPointHeight(lat: number, lon: number, signal?: AbortSignal): Promise<number | null> {
  const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  if (pointHeightCache.has(key)) return pointHeightCache.get(key) ?? null;
  const utm = lonLatToUtm32(lon, lat);
  const values = await fetchHeightChunk([[Math.round(utm.e * 100) / 100, Math.round(utm.n * 100) / 100]], signal);
  const value = values[0] ?? null;
  pointHeightCache.set(key, value);
  while (pointHeightCache.size > 300) {
    const first = pointHeightCache.keys().next().value as string | undefined;
    if (first === undefined) break;
    pointHeightCache.delete(first);
  }
  return value;
}

const WEB_MERCATOR_WORLD = 40075016.68557849;
const MONUMENT_QUERY_PX = 512;

/** Read the official Bodendenkmal feature info (GML) around a map point. */
async function fetchBodenInfoAt(
  lat: number,
  lon: number,
  zoom: number,
  signal: AbortSignal | undefined,
): Promise<MonumentInfo[] | null> {
  // The BLfD service answers GetFeatureInfo only in WGS84 (EPSG:3857 comes back empty).
  // WMS 1.3.0 uses latitude, longitude order for EPSG:4326.
  const groundHalf =
    (WEB_MERCATOR_WORLD / (MONUMENT_QUERY_PX * Math.pow(2, zoom))) *
    (MONUMENT_QUERY_PX / 2) *
    Math.cos((lat * Math.PI) / 180);
  const dLat = groundHalf / 111320;
  const dLon = groundHalf / (111320 * Math.cos((lat * Math.PI) / 180));
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetFeatureInfo',
    LAYERS: LAYER_BODENDENKMAL,
    QUERY_LAYERS: LAYER_BODENDENKMAL,
    STYLES: '',
    CRS: 'EPSG:4326',
    BBOX: `${(lat - dLat).toFixed(6)},${(lon - dLon).toFixed(6)},${(lat + dLat).toFixed(6)},${(lon + dLon).toFixed(6)}`,
    WIDTH: String(MONUMENT_QUERY_PX),
    HEIGHT: String(MONUMENT_QUERY_PX),
    I: String(MONUMENT_QUERY_PX / 2),
    J: String(MONUMENT_QUERY_PX / 2),
    FEATURE_COUNT: '5',
    INFO_FORMAT: 'application/vnd.ogc.gml',
  });
  try {
    const res = await requestWithTimeout(
      `${WMS_BODENDENKMAL}?${params.toString()}`,
      { headers: { Accept: 'application/vnd.ogc.gml, application/xml, text/xml, */*' } },
      signal,
      15000,
    );
    if (!res.ok) return null;
    const text = await res.text();
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    const features = Array.from(doc.getElementsByTagName('*')).filter((el) => /_feature$/i.test(el.tagName));
    const seen = new Set<string>();
    const list: MonumentInfo[] = [];
    for (const node of features) {
      const field = (tag: string): string | null => {
        const child = Array.from(node.children).find((el) => el.tagName.toLowerCase() === tag.toLowerCase());
        const value = child?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
        return value || null;
      };
      const id = field('aktennummer');
      const description = field('beschreibung');
      const status = field('verfahrensstand');
      if (!id && !description) continue;
      const dedupe = id ?? description ?? '';
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      list.push({
        kind: 'bodendenkmal',
        id,
        name: null,
        description,
        status,
        areaHa: null,
        shape: null,
      });
      if (list.length >= 5) break;
    }
    return list;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

/** Read the official Naturdenkmal feature info (GeoJSON) around a map point. */
async function fetchNaturInfoAt(
  lat: number,
  lon: number,
  zoom: number,
  signal: AbortSignal | undefined,
): Promise<MonumentInfo[] | null> {
  // The LfU service hits only in its native UTM 32N grid (EPSG:25832), and its point
  // symbols need a hit a few image pixels wide. Ask with one zoom step less so the hit
  // area matches the triangle you click on the map.
  const utm = lonLatToUtm32(lon, lat);
  const queryZoomNatur = Math.max(8.5, zoom - 1);
  const half =
    (WEB_MERCATOR_WORLD / (MONUMENT_QUERY_PX * Math.pow(2, queryZoomNatur))) *
    (MONUMENT_QUERY_PX / 2) *
    Math.cos((lat * Math.PI) / 180);
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetFeatureInfo',
    LAYERS: LAYERS_NATURDENKMAL,
    QUERY_LAYERS: LAYERS_NATURDENKMAL,
    STYLES: '',
    CRS: 'EPSG:25832',
    BBOX: `${(utm.e - half).toFixed(2)},${(utm.n - half).toFixed(2)},${(utm.e + half).toFixed(2)},${(utm.n + half).toFixed(2)}`,
    WIDTH: String(MONUMENT_QUERY_PX),
    HEIGHT: String(MONUMENT_QUERY_PX),
    I: String(MONUMENT_QUERY_PX / 2),
    J: String(MONUMENT_QUERY_PX / 2),
    FEATURE_COUNT: '8',
    INFO_FORMAT: 'application/geo+json',
  });
  try {
    const res = await requestWithTimeout(
      `${WMS_NATURDENKMAL}?${params.toString()}`,
      { headers: { Accept: 'application/geo+json, application/json, */*' } },
      signal,
      15000,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      features?: Array<{ layerName?: string; properties?: Record<string, unknown> }>;
    };
    if (!Array.isArray(data.features)) return null;
    // Point monuments are more specific than an area that may contain them.
    const sorted = [...data.features].sort((a, b) => {
      const ap = String(a.layerName ?? '').includes('punkt') ? 0 : 1;
      const bp = String(b.layerName ?? '').includes('punkt') ? 0 : 1;
      return ap - bp;
    });
    const seen = new Set<string>();
    const list: MonumentInfo[] = [];
    for (const feature of sorted) {
      const props = feature.properties ?? {};
      const field = (key: string): string | null => {
        const value = props[key];
        if (value == null) return null;
        const text = String(value).replace(/\s+/g, ' ').trim();
        return text || null;
      };
      const id = field('ID');
      const name = field('Name');
      if (!id && !name) continue;
      const areaKey = Object.keys(props).find((key) => /fl(ä|ae)che/i.test(key) && /ha/i.test(key));
      const areaHa = field('Fläche [ha]') ?? (areaKey ? field(areaKey) : null);
      const shape = field('Shape');
      const dedupe = `${id ?? ''}|${shape ?? feature.layerName ?? ''}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      list.push({
        kind: 'naturdenkmal',
        id,
        name,
        description: null,
        status: field('Schutzstatus'),
        areaHa,
        shape,
      });
      if (list.length >= 8) break;
    }
    return list;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

/**
 * Official site data at one spot, asked from the same WMS layers that draw the Monuments
 * overlay. `ok` is false only when both official services failed.
 */
export async function fetchMonumentInfoAt(
  lat: number,
  lon: number,
  zoom: number,
  signal?: AbortSignal,
): Promise<{ features: MonumentInfo[]; ok: boolean }> {
  const queryZoom = Math.round(Math.min(17, Math.max(10, zoom)) * 2) / 2;
  const key = `${lat.toFixed(5)},${lon.toFixed(5)},${queryZoom}`;
  const cached = monumentInfoCache.get(key);
  if (cached) return cached;
  const [boden, natur] = await Promise.allSettled([
    fetchBodenInfoAt(lat, lon, queryZoom, signal),
    fetchNaturInfoAt(lat, lon, queryZoom, signal),
  ]);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const bodenList = boden.status === 'fulfilled' ? boden.value : null;
  const naturList = natur.status === 'fulfilled' ? natur.value : null;
  const result = {
    features: [...(bodenList ?? []), ...(naturList ?? [])],
    ok: bodenList !== null || naturList !== null,
  };
  if (result.ok) {
    monumentInfoCache.set(key, result);
    while (monumentInfoCache.size > MAX_MONUMENT_INFO_CACHE) {
      const first = monumentInfoCache.keys().next().value as string | undefined;
      if (first === undefined) break;
      monumentInfoCache.delete(first);
    }
  }
  return result;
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
