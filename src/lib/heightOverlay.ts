import type { HeightBox, OverlayInfo } from '../types';
import { niceContourInterval, paletteAtT } from './palette';

export interface OverlayBuild {
  canvas: HTMLCanvasElement;
  info: OverlayInfo;
}

const LUT_SIZE = 1024;
const LUT = (() => {
  const lut = new Uint8Array(LUT_SIZE * 3);
  for (let i = 0; i < LUT_SIZE; i++) {
    const [r, g, b] = paletteAtT(i / (LUT_SIZE - 1));
    lut[i * 3] = r;
    lut[i * 3 + 1] = g;
    lut[i * 3 + 2] = b;
  }
  return lut;
})();

// Rendering constants. Every mode shares this one look, so the same height always gets
// the same colour, shading and contour lines.
const MAX_PX = 1024;
const COLOR_ALPHA = 178;
const LINE_ALPHA = 242;
const PAPER: [number, number, number] = [228, 221, 207];
const INK: [number, number, number] = [17, 26, 40];
const SHADE_GAIN = 1.12;
const SHADE_MIN = 0.62;
const SHADE_MAX = 1.16;
const MAJOR_ALPHA = 0.74;
const MINOR_ALPHA = 0.46;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Catmull-Rom interpolation: smooth curves through the height samples (no blocky cells). */
function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * p0 - 5 * p1 + 4 * p2 - p3;
  const c = -p0 + p2;
  return p1 + 0.5 * t * (c + t * (b + t * a));
}

/**
 * Turn a height grid for the visible map bounds into a coloured relief image with
 * hillshade and contour lines. The fill is translucent so the surface beneath (LiDAR
 * relief, aerial photo or old map) stays visible, and contour lines sit above it.
 */
export function buildHeightOverlay(box: HeightBox): OverlayBuild {
  const { n, grid, validMask, bounds, min, max } = box;
  const midLat = ((bounds.south + bounds.north) / 2) * (Math.PI / 180);
  const widthM = (bounds.east - bounds.west) * 111320 * Math.cos(midLat);
  const heightM = (bounds.north - bounds.south) * 110574;
  const aspect = widthM / Math.max(heightM, 1);
  let w: number;
  let h: number;
  if (aspect >= 1) {
    w = MAX_PX;
    h = Math.max(64, Math.round(MAX_PX / aspect));
  } else {
    h = MAX_PX;
    w = Math.max(64, Math.round(MAX_PX * aspect));
  }

  // Separable Catmull-Rom resample. The horizontal pass runs once per source row and is
  // shared by every output row that uses it, so each output pixel needs one curve
  // evaluation instead of sixteen.
  const last = n - 1;
  const invW = last / Math.max(w - 1, 1);
  const invH = last / Math.max(h - 1, 1);
  const colC0 = new Int32Array(w);
  const colC1 = new Int32Array(w);
  const colC2 = new Int32Array(w);
  const colC3 = new Int32Array(w);
  const colFx = new Float32Array(w);
  for (let px = 0; px < w; px++) {
    const u = px * invW;
    const c1 = u >= last ? last : Math.floor(u);
    const fx = u - c1;
    colC1[px] = c1;
    colFx[px] = fx;
    colC0[px] = c1 > 0 ? c1 - 1 : 0;
    colC2[px] = c1 < last ? c1 + 1 : last;
    colC3[px] = c1 + 2 <= last ? c1 + 2 : last;
  }
  const rowFields: Array<Float32Array | undefined> = new Array(n);
  const rowMasks: Array<Float32Array | undefined> = new Array(n);
  const getRowField = (r: number): Float32Array => {
    let row = rowFields[r];
    if (row) return row;
    row = new Float32Array(w);
    const off = r * n;
    for (let px = 0; px < w; px++) {
      row[px] = catmull(
        grid[off + colC0[px]],
        grid[off + colC1[px]],
        grid[off + colC2[px]],
        grid[off + colC3[px]],
        colFx[px],
      );
    }
    rowFields[r] = row;
    return row;
  };
  const getRowMask = (r: number): Float32Array => {
    let row = rowMasks[r];
    if (row) return row;
    row = new Float32Array(w);
    const off = r * n;
    for (let px = 0; px < w; px++) {
      const a = validMask[off + colC1[px]];
      const b = validMask[off + colC2[px]];
      row[px] = a + (b - a) * colFx[px];
    }
    rowMasks[r] = row;
    return row;
  };

  const field = new Float32Array(w * h);
  const valid = new Uint8Array(w * h);
  for (let py = 0; py < h; py++) {
    const v = py * invH;
    const r1 = v >= last ? last : Math.floor(v);
    const fy = v - r1;
    const r0 = r1 > 0 ? r1 - 1 : 0;
    const r2 = r1 < last ? r1 + 1 : last;
    const r3 = r1 + 2 <= last ? r1 + 2 : last;
    const f0 = getRowField(r0);
    const f1 = getRowField(r1);
    const f2 = getRowField(r2);
    const f3 = getRowField(r3);
    const m1 = getRowMask(r1);
    const m2 = getRowMask(r2);
    const out = py * w;
    for (let px = 0; px < w; px++) {
      const o = out + px;
      field[o] = clamp(catmull(f0[px], f1[px], f2[px], f3[px], fy), min, max);
      valid[o] = m1[px] + (m2[px] - m1[px]) * fy >= 0.5 ? 1 : 0;
    }
  }

  const range = Math.max(max - min, 0.5);
  const invRange = 1 / range;
  const dx = widthM / Math.max(w - 1, 1);
  const dy = heightM / Math.max(h - 1, 1);
  const inv2dx = 1 / (2 * dx);
  const inv2dy = 1 / (2 * dy);
  const interval = niceContourInterval(range);
  const data = new Uint8ClampedArray(w * h * 4);
  const lutScale = LUT_SIZE - 1;

  // 1. Height colours with a soft north-west hillshade.
  for (let py = 0; py < h; py++) {
    const row = py * w;
    const innerRow = py > 0 && py < h - 1;
    for (let px = 0; px < w; px++) {
      const idx = row + px;
      const o = idx * 4;
      if (!valid[idx]) {
        data[o] = PAPER[0];
        data[o + 1] = PAPER[1];
        data[o + 2] = PAPER[2];
        data[o + 3] = 255;
        continue;
      }
      const t = clamp((field[idx] - min) * invRange, 0, 1);
      const l = ((t * lutScale) | 0) * 3;
      let r = LUT[l];
      let g = LUT[l + 1];
      let b = LUT[l + 2];
      if (innerRow && px > 0 && px < w - 1) {
        const dzdx = (field[idx + 1] - field[idx - 1]) * inv2dx;
        const dzds = (field[idx + w] - field[idx - w]) * inv2dy;
        const norm = Math.sqrt(1 + dzdx * dzdx + dzds * dzds);
        // Flat ground has dot = 0.63; slopes facing north-west are brighter.
        const dot = (0.55 * (dzdx + dzds) + 0.63) / norm;
        const shade = clamp(1 + SHADE_GAIN * ((dot - 0.63) / 0.63) * 1.15, SHADE_MIN, SHADE_MAX);
        r *= shade;
        g *= shade;
        b *= shade;
      }
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = COLOR_ALPHA;
    }
  }

  // 2. Contour lines from the local slope (about 1 px wide, every fifth line stronger).
  for (let py = 1; py < h - 1; py++) {
    const row = py * w;
    for (let px = 1; px < w - 1; px++) {
      const idx = row + px;
      if (!valid[idx]) continue;
      const hgt = field[idx];
      const gx = (field[idx + 1] - field[idx - 1]) * 0.5;
      const gy = (field[idx + w] - field[idx - w]) * 0.5;
      const grad = Math.sqrt(gx * gx + gy * gy);
      if (grad < 1e-4) continue;
      const level = Math.round(hgt / interval);
      const pxDist = Math.abs(hgt - level * interval) / grad;
      if (pxDist > 1.25) continue;
      const major = ((level % 5) + 5) % 5 === 0;
      const width = major ? 1.45 : 0.95;
      const alpha = clamp(1 - pxDist / width, 0, 1) * (major ? MAJOR_ALPHA : MINOR_ALPHA);
      if (alpha <= 0.004) continue;
      const o = idx * 4;
      data[o] = Math.round(data[o] + (INK[0] - data[o]) * alpha);
      data[o + 1] = Math.round(data[o + 1] + (INK[1] - data[o + 1]) * alpha);
      data[o + 2] = Math.round(data[o + 2] + (INK[2] - data[o + 2]) * alpha);
      // Lines stay crisp above the translucent colour fill.
      if (data[o + 3] < LINE_ALPHA) data[o + 3] = LINE_ALPHA;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.putImageData(new ImageData(data, w, h), 0, 0);

  // 3. A few elevation numbers on every fifth contour line.
  const labelSize = Math.max(11, Math.round(Math.min(w, h) / 44));
  ctx.save();
  ctx.font = `700 ${labelSize}px 'DM Sans Variable', system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const placed: Array<[number, number]> = [];
  const usedLabels = new Set<string>();
  const cols = 2;
  const rows = 2;
  const rx = Math.round(w * 0.11);
  const ry = Math.round(h * 0.13);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = Math.round(w * ((c + 0.5) / cols) + (r % 2 ? w * 0.08 : -w * 0.06));
      const cy = Math.round(h * ((r + 0.5) / rows) + (c % 2 ? -h * 0.04 : h * 0.04));
      let best = -1;
      let bestScore = Infinity;
      const step = 3;
      for (let dy = -ry; dy <= ry; dy += step) {
        const y = cy + dy;
        if (y < labelSize * 2 || y >= h - labelSize * 2) continue;
        for (let dx = -rx; dx <= rx; dx += step) {
          const x = cx + dx;
          if (x < rx || x >= w - rx) continue;
          const idx = y * w + x;
          if (!valid[idx]) continue;
          const val = field[idx];
          const level = Math.round(val / interval);
          if (((level % 5) + 5) % 5 !== 0) continue;
          const off = Math.abs(val - level * interval);
          if (off > 0.06 * interval) continue;
          const label = `${Math.round(val / interval) * interval} m`;
          if (usedLabels.has(label)) continue;
          const score = off + (Math.abs(dx) + Math.abs(dy)) * 0.0015;
          if (score < bestScore) {
            bestScore = score;
            best = idx;
          }
        }
      }
      if (best < 0) continue;
      const y = Math.floor(best / w);
      const x = best % w;
      if (placed.some(([px, py]) => Math.hypot(px - x, py - y) < Math.min(w, h) * 0.3)) continue;
      placed.push([x, y]);
      const label = `${Math.round(field[best] / interval) * interval} m`;
      usedLabels.add(label);
      ctx.lineWidth = Math.max(3, labelSize / 3.4);
      ctx.strokeStyle = 'rgba(250, 247, 240, 0.94)';
      ctx.strokeText(label, x, y);
      ctx.fillStyle = '#16202c';
      ctx.fillText(label, x, y);
    }
  }
  ctx.restore();

  return { canvas, info: { min, max, interval } };
}
