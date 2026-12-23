import type { HeightGridData } from '../types';
import { PALETTE_MAX_HEIGHT, PALETTE_MIN_HEIGHT, buildPaletteLut, niceContourInterval, paletteAtT, relicAtT } from './palette';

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
  relic = false,
): HTMLCanvasElement {
  const out = new ImageData(new Uint8ClampedArray(baseData), size, size);
  const data = out.data;
  const inkR = relic ? 20 : CONTOUR_INK[0];
  const inkG = relic ? 24 : CONTOUR_INK[1];
  const inkB = relic ? 44 : CONTOUR_INK[2];
  const majorAlpha = relic ? 0.68 : 0.54;
  const minorAlpha = relic ? 0.44 : 0.32;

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
      const width = major ? (relic ? 1.35 : 1.2) : relic ? 0.8 : 0.7;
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
  canvas.getContext('2d')!.putImageData(out, 0, 0);

  if (relic) drawContourLabels(canvas.getContext('2d')!, heightField, valid, interval, size);
  return canvas;
}

/** Write a few elevation numbers on every fifth contour line (relic hunting mode). */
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

interface Prepared3D {
  size: number;
  heightField: Float32Array;
  valid: Uint8Array;
  paperData: Uint8ClampedArray;
}

function prepare(heights: HeightGridData): Prepared3D {
  const size = TEXTURE_SIZE;
  const paper = makePaperCanvas(size);
  const paperData = paper.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, size, size).data;
  const { heightField, valid } = buildFields(heights, size);
  return { size, heightField, valid, paperData };
}

/** Fill an ImageData with the absolute (Bavaria-wide) ramp, or with relative colors when local. */
function fillRamp(
  prep: Prepared3D,
  heights: HeightGridData,
  local: boolean,
  relic: boolean,
): Uint8ClampedArray {
  const { size, heightField, valid, paperData } = prep;
  const data = new Uint8ClampedArray(size * size * 4);
  const total = size * size;
  const range = Math.max(heights.max - heights.min, 0.5);
  const localLut = relic ? null : LOCAL_LUT;
  for (let idx = 0; idx < total; idx++) {
    const o = idx * 4;
    if (!valid[idx]) {
      data[o] = paperData[o];
      data[o + 1] = paperData[o + 1];
      data[o + 2] = paperData[o + 2];
      data[o + 3] = 255;
      continue;
    }
    const h = heightField[idx];
    if (local) {
      const t = clamp((h - heights.min) / range, 0, 1);
      if (localLut) {
        const ll = Math.round(t * LOCAL_LUT_SCALE) * 3;
        data[o] = localLut[ll];
        data[o + 1] = localLut[ll + 1];
        data[o + 2] = localLut[ll + 2];
      } else {
        const [r, g, b] = relicAtT(t);
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
      }
    } else {
      const l = lutOffset(h);
      data[o] = LUT[l];
      data[o + 1] = LUT[l + 1];
      data[o + 2] = LUT[l + 2];
    }
    data[o + 3] = 255;
  }
  return data;
}

/** 3D: absolute height tint × official hillshade (LiDAR relief surface). */
export function buildLidarTexture(heights: HeightGridData, relief: ImageBitmap | null): HTMLCanvasElement | undefined {
  if (!relief) return undefined;
  const prep = prepare(heights);
  const shade = buildShadeField(relief, prep.valid, prep.size);
  const base = fillRamp(prep, heights, false, false);
  return dataToCanvas(applyShading(base, shade, 0.34, 1.02), prep.size);
}

/** 3D: local height ramp with soft hillshade and contour lines. */
export function buildHeightsTexture(
  heights: HeightGridData,
  relief: ImageBitmap | null,
  relic = false,
): HTMLCanvasElement {
  const prep = prepare(heights);
  const shade = relief ? buildShadeField(relief, prep.valid, prep.size) : null;
  const base = fillRamp(prep, heights, true, relic);
  const shaded = shade ? applyShading(base, shade, relic ? 0.46 : 0.58, relic ? 1.06 : 1.05) : base;
  const interval = relic
    ? niceContourInterval(Math.max(heights.max - heights.min, 0.5) * 0.55)
    : heights.contourInterval;
  return makeHeightsCanvas(shaded, prep.heightField, prep.valid, interval, prep.size, relic);
}

/** 3D: official DOP20 aerial photo, masked to Bavaria. */
export function buildAerialTexture(heights: HeightGridData, dop: ImageBitmap): HTMLCanvasElement {
  const prep = prepare(heights);
  return makeMaskedImageCanvas(dop, prep.valid, prep.paperData, prep.size);
}

/** 3D: official historical survey map, masked to Bavaria. */
export function buildHistoricTexture(heights: HeightGridData, historic: ImageBitmap): HTMLCanvasElement {
  const prep = prepare(heights);
  return makeMaskedImageCanvas(historic, prep.valid, prep.paperData, prep.size, true);
}
