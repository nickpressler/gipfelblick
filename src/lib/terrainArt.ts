import type { HeightGridData } from '../types';
import { paletteAtT } from './palette';

// The 3D land has a quick 512 px whole-area image that fills the land at once, then sharp
// 1024 px tiles cover it from the middle outwards (see the tile section at the end of this
// file). Height colours are built locally at 2048 px (1536 px on phones).
const COMPACT_SCREEN = typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches;
export const TEXTURE_SIZE = COMPACT_SCREEN ? 1536 : 2048;
/** Quick whole-area image, shown at once while the sharp tiles and full heights load. */
export const QUICK_TEXTURE_PX = 512;
export const COMPACT_TEXTURES = COMPACT_SCREEN;
type SourceImage = ImageBitmap | HTMLCanvasElement;
const PAPER = '#e4ddcf';
const PAPER_HATCH = 'rgba(19, 37, 31, 0.06)';
const PAPER_HATCH_FINE = 'rgba(19, 37, 31, 0.035)';
const CONTOUR_INK: [number, number, number] = [18, 26, 42];

// Height colours stretch the same natural ramp across the heights in view, in 2D and 3D alike.
const LOCAL_LUT_SIZE = 2048;
const LOCAL_LUT = (() => {
  const lut = new Uint8Array(LOCAL_LUT_SIZE * 3);
  for (let i = 0; i < LOCAL_LUT_SIZE; i++) {
    const [r, g, b] = paletteAtT(i / (LOCAL_LUT_SIZE - 1));
    lut[i * 3] = r;
    lut[i * 3 + 1] = g;
    lut[i * 3 + 2] = b;
  }
  return lut;
})();
const LOCAL_LUT_SCALE = LOCAL_LUT_SIZE - 1;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Warm paper with a faint surveyor's hatch: used where Bavaria has no official data. */
function makePaperCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, size, size);

  // Keep the hatch the same visual size at every texture size.
  const scale = size / 1024;
  ctx.lineWidth = 1.2 * scale;
  ctx.strokeStyle = PAPER_HATCH;
  const step = 24 * scale;
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
  }

  ctx.lineWidth = 1 * scale;
  ctx.strokeStyle = PAPER_HATCH_FINE;
  const fineStep = 48 * scale;
  for (let i = -size; i < size * 2; i += fineStep) {
    ctx.beginPath();
    ctx.moveTo(i + size, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }
  return canvas;
}

// The paper pixels are the same for every place, so build them only once.
let paperDataCache: Uint8ClampedArray | null = null;
function getPaperData(): Uint8ClampedArray {
  if (!paperDataCache) {
    const paper = makePaperCanvas(TEXTURE_SIZE);
    paperDataCache = paper
      .getContext('2d', { willReadFrequently: true })!
      .getImageData(0, 0, TEXTURE_SIZE, TEXTURE_SIZE).data;
  }
  return paperDataCache;
}

/**
 * Resample the height grid to a full-resolution field.
 * Row 0 is north, column 0 is west — matching the WMS image orientation.
 * A separable bilinear pass keeps this loop light: one horizontal pass per grid row,
 * then two reads per pixel in the vertical pass.
 */
function buildFields(
  heights: HeightGridData,
  size: number,
): { heightField: Float32Array; valid: Uint8Array } {
  const n = heights.n;
  const grid = heights.grid;
  const mask = heights.validMask;
  const last = n - 1;
  const inv = 1 / (size - 1);

  const col0 = new Int32Array(size);
  const colFx = new Float32Array(size);
  for (let px = 0; px < size; px++) {
    const u = px * inv * last;
    const c0 = Math.min(last - 1, Math.floor(u));
    col0[px] = c0;
    colFx[px] = u - c0;
  }
  const row0s = new Int32Array(size);
  const rowFy = new Float32Array(size);
  for (let py = 0; py < size; py++) {
    const v = py * inv * last;
    const r0 = Math.min(last - 1, Math.floor(v));
    row0s[py] = r0;
    rowFy[py] = v - r0;
  }

  // Horizontal interpolation for each grid row.
  const rowFields = new Float32Array(n * size);
  const rowMasks = new Float32Array(n * size);
  for (let r = 0; r < n; r++) {
    const src = r * n;
    const dst = r * size;
    for (let px = 0; px < size; px++) {
      const c0 = col0[px];
      const fx = colFx[px];
      const g0 = grid[src + c0];
      rowFields[dst + px] = g0 + (grid[src + c0 + 1] - g0) * fx;
      const m0 = mask[src + c0];
      rowMasks[dst + px] = m0 + (mask[src + c0 + 1] - m0) * fx;
    }
  }

  const heightField = new Float32Array(size * size);
  const valid = new Uint8Array(size * size);
  for (let py = 0; py < size; py++) {
    const r0 = row0s[py];
    const fy = rowFy[py];
    const a = r0 * size;
    const b = a + size;
    const out = py * size;
    for (let px = 0; px < size; px++) {
      const top = rowFields[a + px];
      heightField[out + px] = top + (rowFields[b + px] - top) * fy;
      const mtop = rowMasks[a + px];
      valid[out + px] = mtop + (rowMasks[b + px] - mtop) * fy >= 0.5 ? 1 : 0;
    }
  }

  return { heightField, valid };
}

/** Draw an official image and replace everything outside Bavaria with warm paper. */
function makeMaskedImageCanvas(
  image: SourceImage,
  valid: Uint8Array,
  paperData: Uint8ClampedArray,
  size: number,
  blankWhite = false,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, size, size);
  const out = ctx.getImageData(0, 0, size, size);
  const data = out.data;
  for (let idx = 0; idx < valid.length; idx++) {
    const o = idx * 4;
    const outside = !valid[idx];
    // Old survey sheets have pure white gaps where no map was drawn. Show them as paper.
    const whiteGap = blankWhite && data[o] >= 245 && data[o + 1] >= 245 && data[o + 2] >= 245;
    if (!outside && !whiteGap) continue;
    data[o] = paperData[o];
    data[o + 1] = paperData[o + 1];
    data[o + 2] = paperData[o + 2];
    data[o + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}

/** Add contour lines and a few elevation numbers on top of already-coloured relief. */
function makeHeightsCanvas(
  baseData: Uint8ClampedArray,
  heightField: Float32Array,
  valid: Uint8Array,
  interval: number,
  size: number,
): HTMLCanvasElement {
  const out = new ImageData(new Uint8ClampedArray(baseData), size, size);
  const data = out.data;
  const inkR = CONTOUR_INK[0];
  const inkG = CONTOUR_INK[1];
  const inkB = CONTOUR_INK[2];
  const majorAlpha = 0.64;
  const minorAlpha = 0.42;

  for (let py = 1; py < size - 1; py++) {
    const rowStart = py * size;
    for (let px = 1; px < size - 1; px++) {
      const idx = rowStart + px;
      if (!valid[idx]) continue;

      const h = heightField[idx];
      const gx = (heightField[idx + 1] - heightField[idx - 1]) * 0.5;
      const gy = (heightField[idx + size] - heightField[idx - size]) * 0.5;
      const grad = Math.sqrt(gx * gx + gy * gy);
      if (grad < 1e-4) continue;

      const level = Math.round(h / interval);
      const pxDist = Math.abs(h - level * interval) / grad;
      if (pxDist > 1.15) continue;

      const major = ((level % 5) + 5) % 5 === 0;
      const width = major ? 1.35 : 0.8;
      const alpha = clamp(1 - pxDist / width, 0, 1) * (major ? majorAlpha : minorAlpha);
      if (alpha <= 0.004) continue;

      const o = idx * 4;
      data[o] = Math.round(data[o] + (inkR - data[o]) * alpha);
      data[o + 1] = Math.round(data[o + 1] + (inkG - data[o + 1]) * alpha);
      data[o + 2] = Math.round(data[o + 2] + (inkB - data[o + 2]) * alpha);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.putImageData(out, 0, 0);
  drawContourLabels(ctx, heightField, valid, interval, size);
  return canvas;
}

/** Write a few elevation numbers on every fifth contour line. */
function drawContourLabels(
  ctx: CanvasRenderingContext2D,
  heightField: Float32Array,
  valid: Uint8Array,
  interval: number,
  size: number,
): void {
  ctx.save();
  ctx.font = `700 ${Math.round(size / 124)}px 'DM Sans Variable', system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const step = Math.round(size / 15);
  const placed: Array<[number, number]> = [];
  const cols = 3;
  const rows = 3;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = Math.round(size * (0.2 + c * 0.3) + (r % 2) * size * 0.07);
      const cy = Math.round(size * (0.22 + r * 0.28));
      let best = -1;
      let bestScore = Infinity;
      const rx = Math.round(size * 0.075);
      const ry = Math.round(size * 0.075);
      for (let dy = -ry; dy <= ry; dy += 3) {
        const y = cy + dy;
        if (y < step || y >= size - step) continue;
        for (let dx = -rx; dx <= rx; dx += 3) {
          const x = cx + dx;
          if (x < rx || x >= size - rx) continue;
          const idx = y * size + x;
          if (!valid[idx]) continue;
          const val = heightField[idx];
          const level = Math.round(val / interval);
          if (((level % 5) + 5) % 5 !== 0) continue;
          const off = Math.abs(val - level * interval);
          if (off > 0.1 * interval) continue;
          const score = off + (Math.abs(dx) + Math.abs(dy)) * 0.002;
          if (score < bestScore) {
            bestScore = score;
            best = idx;
          }
        }
      }
      if (best < 0) continue;
      const y = Math.floor(best / size);
      const x = best % size;
      if (placed.some(([px, py]) => Math.hypot(px - x, py - y) < size * 0.2)) continue;
      placed.push([x, y]);
      const label = `${Math.round(heightField[best] / interval) * interval} m`;
      ctx.lineWidth = Math.max(3, size / 380);
      ctx.strokeStyle = 'rgba(250, 247, 240, 0.92)';
      ctx.lineJoin = 'round';
      ctx.strokeText(label, x, y);
      ctx.fillStyle = '#16202c';
      ctx.fillText(label, x, y);
    }
  }
  ctx.restore();
}

/** Read the official hillshade and turn it into a 0–1 light field (1 = no shading, e.g. outside Bavaria). */
function buildShadeField(relief: SourceImage, valid: Uint8Array, size: number): Float32Array {
  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d', { willReadFrequently: true })!;
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(relief, 0, 0, size, size);
  const rel = bctx.getImageData(0, 0, size, size).data;
  const field = new Float32Array(size * size);
  field.fill(1);
  for (let i = 0, p = 0; i < rel.length; i += 4, p++) {
    if (rel[i + 3] < 128 || !valid[p]) continue;
    const l = (0.299 * rel[i] + 0.587 * rel[i + 1] + 0.114 * rel[i + 2]) / 255;
    // Slight S-curve keeps flat ground bright while giving shaded slopes more depth.
    field[p] = l < 0.5 ? 0.5 * Math.pow(l * 2, 1.12) : 1 - 0.5 * Math.pow((1 - l) * 2, 1.12);
  }
  return field;
}

/** Multiply the colors by the hillshade, in place, from `low` on the darkest slope to `high` on lit ground. */
function applyShading(baseData: Uint8ClampedArray, shade: Float32Array, low: number, high: number): void {
  for (let p = 0, i = 0; p < shade.length; p++, i += 4) {
    const s = shade[p];
    if (s >= 1) continue;
    const factor = low + (high - low) * s;
    baseData[i] = clamp(baseData[i] * factor, 0, 255);
    baseData[i + 1] = clamp(baseData[i + 1] * factor, 0, 255);
    baseData[i + 2] = clamp(baseData[i + 2] * factor, 0, 255);
  }
}

interface Prepared3D {
  size: number;
  heightField: Float32Array;
  valid: Uint8Array;
  paperData: Uint8ClampedArray;
}

// The resampled height field belongs to one terrain payload; keep it while that payload lives
// so another surface (for example LiDAR after aerial) does not resample 2048 × 2048 pixels again.
const preparedCache = new WeakMap<HeightGridData, Prepared3D>();

function prepare(heights: HeightGridData): Prepared3D {
  const existing = preparedCache.get(heights);
  if (existing) return existing;
  const size = TEXTURE_SIZE;
  const { heightField, valid } = buildFields(heights, size);
  const prep: Prepared3D = { size, heightField, valid, paperData: getPaperData() };
  preparedCache.set(heights, prep);
  return prep;
}

/** Fill an ImageData with the same natural ramp as the 2D overlay, stretched across the heights in view. */
function fillRamp(prep: Prepared3D, heights: HeightGridData): Uint8ClampedArray {
  const { size, heightField, valid, paperData } = prep;
  const data = new Uint8ClampedArray(size * size * 4);
  const total = size * size;
  const range = Math.max(heights.max - heights.min, 0.5);
  const invRange = 1 / range;
  for (let idx = 0; idx < total; idx++) {
    const o = idx * 4;
    if (!valid[idx]) {
      data[o] = paperData[o];
      data[o + 1] = paperData[o + 1];
      data[o + 2] = paperData[o + 2];
      data[o + 3] = 255;
      continue;
    }
    const t = clamp((heightField[idx] - heights.min) * invRange, 0, 1);
    const l = ((t * LOCAL_LUT_SCALE + 0.5) | 0) * 3;
    data[o] = LOCAL_LUT[l];
    data[o + 1] = LOCAL_LUT[l + 1];
    data[o + 2] = LOCAL_LUT[l + 2];
    data[o + 3] = 255;
  }
  return data;
}

/** 3D: the bare official hillshade (LiDAR relief surface), masked to Bavaria. */
export function buildLidarTexture(heights: HeightGridData, relief: SourceImage): HTMLCanvasElement {
  const prep = prepare(heights);
  return makeMaskedImageCanvas(relief, prep.valid, prep.paperData, prep.size);
}

/** 3D: height colours with soft hillshade and contour lines. Same natural colours as the 2D map. */
export function buildHeightsTexture(
  heights: HeightGridData,
  relief: SourceImage | null,
): HTMLCanvasElement {
  const prep = prepare(heights);
  const base = fillRamp(prep, heights);
  if (relief) {
    const shade = buildShadeField(relief, prep.valid, prep.size);
    applyShading(base, shade, 0.52, 1.05);
  }
  return makeHeightsCanvas(base, prep.heightField, prep.valid, heights.contourInterval, prep.size);
}

/** 3D: official DOP20 aerial photo, masked to Bavaria. */
export function buildAerialTexture(heights: HeightGridData, dop: SourceImage): HTMLCanvasElement {
  const prep = prepare(heights);
  return makeMaskedImageCanvas(dop, prep.valid, prep.paperData, prep.size);
}

/** 3D: official historical survey map, masked to Bavaria. */
export function buildHistoricTexture(heights: HeightGridData, historic: SourceImage): HTMLCanvasElement {
  const prep = prepare(heights);
  return makeMaskedImageCanvas(historic, prep.valid, prep.paperData, prep.size, true);
}

// ——— High-resolution 3D surface tiles ———
// Online 3D land uses 1024 px tiles: 3 × 3 on phones (3072 px across), 4 × 4 on smaller
// screens (4096 px) and 5 × 5 on larger desktops (5120 px, about 1.6 m per pixel across
// 8 km). Every tile is its own small texture, so sharp tiles near the middle show at once
// instead of re-uploading one huge image. The quick 512 px base image fills the whole land
// first. A download keeps its own smaller stored images.
export const DETAIL_TILE_PX = 1024;
const VIEW_WIDTH = typeof window !== 'undefined' ? window.innerWidth : 1280;
export const DETAIL_TILES = COMPACT_TEXTURES ? 3 : VIEW_WIDTH < 1200 ? 4 : 5;
const DETAIL_PAPER: [number, number, number] = [228, 221, 207];

function detailRegionNeedsMask(
  heights: HeightGridData,
  col: number,
  row: number,
  tiles: number,
): boolean {
  const n = heights.n;
  const last = n - 1;
  const u0 = (col / tiles) * last;
  const u1 = ((col + 1) / tiles) * last;
  const v0 = (row / tiles) * last;
  const v1 = ((row + 1) / tiles) * last;
  const c0 = Math.max(0, Math.floor(u0) - 1);
  const c1 = Math.min(last, Math.ceil(u1) + 1);
  const r0 = Math.max(0, Math.floor(v0) - 1);
  const r1 = Math.min(last, Math.ceil(v1) + 1);
  for (let r = r0; r <= r1; r++) {
    const base = r * n;
    for (let c = c0; c <= c1; c++) {
      if (!heights.validMask[base + c]) return true;
    }
  }
  return false;
}

/** Replace everything outside Bavaria in one 1024 px tile with warm paper (and white gaps). */
function maskDetailRegion(
  ctx: CanvasRenderingContext2D,
  heights: HeightGridData,
  size: number,
  col: number,
  row: number,
  tiles: number,
  blankWhite: boolean,
): void {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  const n = heights.n;
  const last = n - 1;
  const mask = heights.validMask;
  const denom = size - 1;
  const c0 = new Int32Array(size);
  const fxArr = new Float32Array(size);
  for (let lx = 0; lx < size; lx++) {
    const u = ((col + lx / denom) / tiles) * last;
    const i0 = Math.min(last - 1, Math.floor(u));
    c0[lx] = i0;
    fxArr[lx] = u - i0;
  }
  for (let ly = 0; ly < size; ly++) {
    const v = ((row + ly / denom) / tiles) * last;
    const r0 = Math.min(last - 1, Math.floor(v));
    const fy = v - r0;
    const top = r0 * n;
    const bot = (r0 + 1) * n;
    let o = ly * size * 4;
    for (let lx = 0; lx < size; lx++, o += 4) {
      const cc = c0[lx];
      const fx = fxArr[lx];
      const m =
        mask[top + cc] * (1 - fx) * (1 - fy) +
        mask[top + cc + 1] * fx * (1 - fy) +
        mask[bot + cc] * (1 - fx) * fy +
        mask[bot + cc + 1] * fx * fy;
      const whiteGap = blankWhite && d[o] >= 245 && d[o + 1] >= 245 && d[o + 2] >= 245;
      if (m >= 0.5 && !whiteGap) continue;
      d[o] = DETAIL_PAPER[0];
      d[o + 1] = DETAIL_PAPER[1];
      d[o + 2] = DETAIL_PAPER[2];
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function drawMaskedTile(
  heights: HeightGridData,
  bitmap: ImageBitmap,
  col: number,
  row: number,
  tiles: number,
  blankWhite: boolean,
  smooth: boolean,
): HTMLCanvasElement {
  const size = DETAIL_TILE_PX;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = smooth;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, size, size);
  if (detailRegionNeedsMask(heights, col, row, tiles)) {
    maskDetailRegion(ctx, heights, size, col, row, tiles, blankWhite);
  }
  return canvas;
}

/** Quick 512 px image of the whole area, shown at once while the sharp tiles load. */
export function buildBaseCanvas(
  heights: HeightGridData,
  bitmap: ImageBitmap | null,
  blankWhite = false,
): HTMLCanvasElement {
  if (bitmap) return drawMaskedTile(heights, bitmap, 0, 0, 1, blankWhite, true);
  const size = DETAIL_TILE_PX;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, size, size);
  if (detailRegionNeedsMask(heights, 0, 0, 1)) maskDetailRegion(ctx, heights, size, 0, 0, 1, blankWhite);
  return canvas;
}

/** One sharp 1024 px official tile, masked to Bavaria. Row 0 is north, column 0 is west. */
export function buildTileCanvas(
  heights: HeightGridData,
  bitmap: ImageBitmap,
  col: number,
  row: number,
  blankWhite = false,
): HTMLCanvasElement {
  return drawMaskedTile(heights, bitmap, col, row, DETAIL_TILES, blankWhite, false);
}
