import type { HeightGridData, TerrainTextures } from '../types';
import { PALETTE_MAX_HEIGHT, PALETTE_MIN_HEIGHT, buildPaletteLut, paletteAtT } from './palette';

// Smaller screens get 1536 px textures to keep memory use safe on phones.
// Tablets and desktops get 2048 px textures for clearly sharper land.
const COMPACT_SCREEN = typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches;
export const TEXTURE_SIZE = COMPACT_SCREEN ? 1536 : 2048;
export const COMPACT_TEXTURES = COMPACT_SCREEN;
const PAPER = '#dcd4c4';
const PAPER_HATCH = 'rgba(19, 37, 31, 0.075)';
const PAPER_HATCH_FINE = 'rgba(19, 37, 31, 0.045)';
const CONTOUR_INK: [number, number, number] = [16, 40, 32];
const LUT_SIZE = 2048;
const LUT = buildPaletteLut(LUT_SIZE);
const LUT_SCALE = (LUT_SIZE - 1) / (PALETTE_MAX_HEIGHT - PALETTE_MIN_HEIGHT);

// The "Height colors" surface stretches the same ramp across the heights in view,
// so lowland towns and high summits both show clear color steps.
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

  // Keep the hatch the same visual size at 1536 and 2048 px.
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

/**
 * Resample the height grid to a full-resolution field.
 * Row 0 is north, column 0 is west — matching the WMS image orientation.
 */
function buildFields(
  heights: HeightGridData,
  size: number,
): { heightField: Float32Array; valid: Uint8Array } {
  const n = heights.n;
  const grid = heights.grid;
  const mask = heights.validMask;
  const heightsField = new Float32Array(size * size);
  const valid = new Uint8Array(size * size);
  const last = n - 1;
  const inv = 1 / (size - 1);

  for (let py = 0; py < size; py++) {
    const v = py * inv * last;
    const r0 = Math.min(last - 1, Math.floor(v));
    const fy = v - r0;
    const row0 = r0 * n;
    const row1 = row0 + n;

    for (let px = 0; px < size; px++) {
      const u = px * inv * last;
      const c0 = Math.min(last - 1, Math.floor(u));
      const fx = u - c0;
      const g00 = grid[row0 + c0];
      const g01 = grid[row0 + c0 + 1];
      const g10 = grid[row1 + c0];
      const g11 = grid[row1 + c0 + 1];
      const top = g00 + (g01 - g00) * fx;
      const bottom = g10 + (g11 - g10) * fx;
      heightsField[py * size + px] = top + (bottom - top) * fy;

      const m00 = mask[row0 + c0];
      const m01 = mask[row0 + c0 + 1];
      const m10 = mask[row1 + c0];
      const m11 = mask[row1 + c0 + 1];
      const mtop = m00 + (m01 - m00) * fx;
      const mbottom = m10 + (m11 - m10) * fx;
      valid[py * size + px] = mtop + (mbottom - mtop) * fy >= 0.5 ? 1 : 0;
    }
  }

  return { heightField: heightsField, valid };
}

function lutOffset(height: number): number {
  return clamp(Math.round((height - PALETTE_MIN_HEIGHT) * LUT_SCALE), 0, LUT_SIZE - 1) * 3;
}

/** Draw an official image and replace everything outside Bavaria with warm paper. */
function makeMaskedImageCanvas(
  image: ImageBitmap,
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

  for (let py = 1; py < size - 1; py++) {
    const rowStart = py * size;
    for (let px = 1; px < size - 1; px++) {
      const idx = rowStart + px;
      if (!valid[idx]) continue;

      const h = heightField[idx];
      const gx = (heightField[idx + 1] - heightField[idx - 1]) * 0.5;
      const gy = (heightField[idx + size] - heightField[idx - size]) * 0.5;
      const grad = Math.hypot(gx, gy);
      if (grad < 1e-4) continue;

      const level = Math.round(h / interval);
      const distanceMeters = Math.abs(h - level * interval);
      const pxDist = distanceMeters / grad;
      if (pxDist > 1.15) continue;

      const major = ((level % 5) + 5) % 5 === 0;
      const width = major ? 1.2 : 0.7;
      const alpha = clamp(1 - pxDist / width, 0, 1) * (major ? 0.54 : 0.32);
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
  canvas.getContext('2d')!.putImageData(out, 0, 0);
  return canvas;
}

/** Read the official hillshade and turn it into a 0–1 light field (1 = no shading, e.g. outside Bavaria). */
function buildShadeField(relief: ImageBitmap, valid: Uint8Array, size: number): Float32Array {
  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d', { willReadFrequently: true })!;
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

/** Multiply the colors by the hillshade, from `low` on the darkest slope to `high` on lit ground. */
function applyShading(
  baseData: Uint8ClampedArray,
  shade: Float32Array,
  low: number,
  high: number,
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(baseData);
  for (let p = 0, i = 0; p < shade.length; p++, i += 4) {
    const s = shade[p];
    if (s >= 1) continue;
    const factor = low + (high - low) * s;
    data[i] = clamp(data[i] * factor, 0, 255);
    data[i + 1] = clamp(data[i + 1] * factor, 0, 255);
    data[i + 2] = clamp(data[i + 2] * factor, 0, 255);
  }
  return data;
}

function dataToCanvas(data: Uint8ClampedArray, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), size, size), 0, 0);
  return canvas;
}

/**
 * Build the textured layers from official heights and WMS images:
 *  - aerial: official DOP20 photo over the 3D surface
 *  - lidar: absolute height tint × official hillshade (both from LiDAR terrain data)
 *  - historic: official historical survey map (Positionsblätter or Uraufnahme)
 *  - heights: local height ramp with soft hillshade and fine contour lines
 */
export function buildTerrainTextures(
  heights: HeightGridData,
  dop: ImageBitmap | null,
  relief: ImageBitmap | null,
  historic: ImageBitmap | null,
): TerrainTextures {
  const size = TEXTURE_SIZE;
  const paper = makePaperCanvas(size);
  const paperData = paper.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, size, size).data;
  const { heightField, valid } = buildFields(heights, size);

  const base = new ImageData(size, size);
  const localBase = new ImageData(size, size);
  const bd = base.data;
  const ld = localBase.data;
  const total = size * size;
  const range = Math.max(heights.max - heights.min, 0.5);
  for (let idx = 0; idx < total; idx++) {
    const o = idx * 4;
    if (valid[idx]) {
      const h = heightField[idx];
      const l = lutOffset(h);
      bd[o] = LUT[l];
      bd[o + 1] = LUT[l + 1];
      bd[o + 2] = LUT[l + 2];
      bd[o + 3] = 255;

      const t = clamp((h - heights.min) / range, 0, 1);
      const ll = Math.round(t * LOCAL_LUT_SCALE) * 3;
      ld[o] = LOCAL_LUT[ll];
      ld[o + 1] = LOCAL_LUT[ll + 1];
      ld[o + 2] = LOCAL_LUT[ll + 2];
      ld[o + 3] = 255;
    } else {
      bd[o] = paperData[o];
      bd[o + 1] = paperData[o + 1];
      bd[o + 2] = paperData[o + 2];
      bd[o + 3] = 255;
      ld[o] = paperData[o];
      ld[o + 1] = paperData[o + 1];
      ld[o + 2] = paperData[o + 2];
      ld[o + 3] = 255;
    }
  }

  const shade = relief ? buildShadeField(relief, valid, size) : null;
  const lidarData = shade ? applyShading(bd, shade, 0.34, 1.02) : null;
  const heightsBase = shade ? applyShading(ld, shade, 0.58, 1.05) : ld;
  const heightsCanvas = makeHeightsCanvas(heightsBase, heightField, valid, heights.contourInterval, size);

  return {
    aerial: dop ? makeMaskedImageCanvas(dop, valid, paperData, size) : undefined,
    lidar: lidarData ? dataToCanvas(lidarData, size) : undefined,
    historic: historic ? makeMaskedImageCanvas(historic, valid, paperData, size, true) : undefined,
    heights: heightsCanvas,
  };
}
