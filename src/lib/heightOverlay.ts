import type { HeightBox, OverlayInfo } from '../types';
import { niceContourInterval, paletteAtT, relicAtT } from './palette';

export interface OverlayBuild {
  canvas: HTMLCanvasElement;
  info: OverlayInfo;
}

const LUT_SIZE = 1024;
function makeLut(fn: (t: number) => [number, number, number]): Uint8Array {
  const lut = new Uint8Array(LUT_SIZE * 3);
  for (let i = 0; i < LUT_SIZE; i++) {
    const [r, g, b] = fn(i / (LUT_SIZE - 1));
    lut[i * 3] = r;
    lut[i * 3 + 1] = g;
    lut[i * 3 + 2] = b;
  }
  return lut;
}
const LUT = makeLut(paletteAtT);
const RELIC_LUT = makeLut(relicAtT);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Catmull-Rom interpolation: smooth curves through the height samples (no blocky cells). */
function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
  const b = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3;
  const c = -0.5 * p0 + 0.5 * p2;
  return ((a * t + b) * t + c) * t + p1;
}

/**
 * Turn a height grid for the visible map bounds into a coloured relief image with
 * hillshade and contour lines. Relic hunting uses a vivid multi-hue ramp, denser
 * contours with elevation numbers, and a semi-transparent fill so the official
 * LiDAR hillshade underneath shows fine earthworks, walls and old roads.
 */
export function buildHeightOverlay(box: HeightBox, relic: boolean): OverlayBuild {
  const { n, grid, validMask, bounds, min, max } = box;
  const midLat = ((bounds.south + bounds.north) / 2) * (Math.PI / 180);
  const widthM = (bounds.east - bounds.west) * 111320 * Math.cos(midLat);
  const heightM = (bounds.north - bounds.south) * 110574;
  const maxPx = relic ? 960 : 800;
  const aspect = widthM / Math.max(heightM, 1);
  let w: number;
  let h: number;
  if (aspect >= 1) {
    w = maxPx;
    h = Math.max(64, Math.round(maxPx / aspect));
  } else {
    h = maxPx;
    w = Math.max(64, Math.round(maxPx * aspect));
  }

  // Smooth resample of the height grid to canvas pixels.
  const field = new Float32Array(w * h);
  const valid = new Uint8Array(w * h);
  const last = n - 1;
  const invW = 1 / Math.max(w - 1, 1);
  const invH = 1 / Math.max(h - 1, 1);
  for (let py = 0; py < h; py++) {
    const v = py * invH * last;
    const r1 = Math.min(last, Math.floor(v));
    const fy = v - r1;
    const r0 = Math.max(0, r1 - 1);
    const r2 = Math.min(last, r1 + 1);
    const r3 = Math.min(last, r1 + 2);
    const o0 = r0 * n;
    const o1 = r1 * n;
    const o2 = r2 * n;
    const o3 = r3 * n;
    for (let px = 0; px < w; px++) {
      const u = px * invW * last;
      const c1 = Math.min(last, Math.floor(u));
      const fx = u - c1;
      const c0 = Math.max(0, c1 - 1);
      const c2 = Math.min(last, c1 + 1);
      const c3 = Math.min(last, c1 + 2);
      const i0 = catmull(grid[o0 + c0], grid[o0 + c1], grid[o0 + c2], grid[o0 + c3], fx);
      const i1 = catmull(grid[o1 + c0], grid[o1 + c1], grid[o1 + c2], grid[o1 + c3], fx);
      const i2 = catmull(grid[o2 + c0], grid[o2 + c1], grid[o2 + c2], grid[o2 + c3], fx);
      const i3 = catmull(grid[o3 + c0], grid[o3 + c1], grid[o3 + c2], grid[o3 + c3], fx);
      const o = py * w + px;
      field[o] = clamp(catmull(i0, i1, i2, i3, fy), min, max);

      const m00 = validMask[o1 + c1];
      const m01 = validMask[o1 + c2];
      const m10 = validMask[o2 + c1];
      const m11 = validMask[o2 + c2];
      const top = m00 + (m01 - m00) * fx;
      const bottom = m10 + (m11 - m10) * fx;
      valid[o] = top + (bottom - top) * fy >= 0.5 ? 1 : 0;
    }
  }

  const range = Math.max(max - min, 0.5);
  const lut = relic ? RELIC_LUT : LUT;
  const dx = widthM / Math.max(w - 1, 1);
  const dy = heightM / Math.max(h - 1, 1);
  // Relic hunting draws about twice as many contour lines as the normal colour view.
  const interval = niceContourInterval(range * (relic ? 0.55 : 1));
  const shadeGain = relic ? 1.4 : 1.05;
  const colorAlpha = relic ? 180 : 255;
  const data = new Uint8ClampedArray(w * h * 4);

  // 1. Height colours with a directional (north-west light) hillshade.
  for (let py = 0; py < h; py++) {
    const row = py * w;
    for (let px = 0; px < w; px++) {
      const idx = row + px;
      const o = idx * 4;
      if (!valid[idx]) {
        data[o] = 222;
        data[o + 1] = 214;
        data[o + 2] = 197;
        data[o + 3] = 255;
        continue;
      }
      const t = clamp((field[idx] - min) / range, 0, 1);
      const l = Math.round(t * (LUT_SIZE - 1)) * 3;
      let r = lut[l];
      let g = lut[l + 1];
      let b = lut[l + 2];
      if (px > 0 && px < w - 1 && py > 0 && py < h - 1) {
        const dzdx = (field[idx + 1] - field[idx - 1]) / (2 * dx);
        const dzds = (field[idx + w] - field[idx - w]) / (2 * dy);
        const norm = Math.sqrt(1 + dzdx * dzdx + dzds * dzds);
        // Flat ground has dot = 0.63; slopes facing north-west are brighter.
        const dot = (0.55 * (dzdx + dzds) + 0.63) / norm;
        const shade = clamp(1 + shadeGain * ((dot - 0.63) / 0.63) * 1.15, 0.42, 1.28);
        r *= shade;
        g *= shade;
        b *= shade;
      }
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = colorAlpha;
    }
  }

  // 2. Contour lines from the local slope (about 1 px wide, every fifth line stronger).
  const inkR = relic ? 18 : 16;
  const inkG = relic ? 22 : 40;
  const inkB = relic ? 40 : 32;
  const majorAlpha = relic ? 0.8 : 0.52;
  const minorAlpha = relic ? 0.55 : 0.32;
  for (let py = 1; py < h - 1; py++) {
    const row = py * w;
    for (let px = 1; px < w - 1; px++) {
      const idx = row + px;
      if (!valid[idx]) continue;
      const hgt = field[idx];
      const gx = (field[idx + 1] - field[idx - 1]) * 0.5;
      const gy = (field[idx + w] - field[idx - w]) * 0.5;
      const grad = Math.hypot(gx, gy);
      if (grad < 1e-4) continue;
      const level = Math.round(hgt / interval);
      const pxDist = Math.abs(hgt - level * interval) / grad;
      if (pxDist > 1.25) continue;
      const major = ((level % 5) + 5) % 5 === 0;
      const width = major ? (relic ? 1.5 : 1.2) : relic ? 0.9 : 0.75;
      const alpha = clamp(1 - pxDist / width, 0, 1) * (major ? majorAlpha : minorAlpha);
      if (alpha <= 0.004) continue;
      const o = idx * 4;
      data[o] = Math.round(data[o] + (inkR - data[o]) * alpha);
      data[o + 1] = Math.round(data[o + 1] + (inkG - data[o + 1]) * alpha);
      data[o + 2] = Math.round(data[o + 2] + (inkB - data[o + 2]) * alpha);
      // Lines stay crisp above the translucent colour fill in relic mode.
      if (relic) data[o + 3] = Math.max(data[o + 3], 238);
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

  return { canvas, info: { min, max, interval, relic } };
}
