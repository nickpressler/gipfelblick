import type { HeightGridData, HeightBox, OverlayInfo } from '../types';
import { utm32ToLonLat } from './geo';
import { buildHeightOverlay } from './heightOverlay';

/** Corners of a map image in map order: north-west, north-east, south-east, south-west. */
export type AreaQuad = [[number, number], [number, number], [number, number], [number, number]];

export interface AreaBbox {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** MapLibre image corners for the UTM square of a downloaded area (WGS84). */
export function quadForHeights(heights: HeightGridData): AreaQuad {
  const b = heights.bounds;
  const nw = utm32ToLonLat(b.minE, b.maxN);
  const ne = utm32ToLonLat(b.maxE, b.maxN);
  const se = utm32ToLonLat(b.maxE, b.minN);
  const sw = utm32ToLonLat(b.minE, b.minN);
  return [
    [nw.lon, nw.lat],
    [ne.lon, ne.lat],
    [se.lon, se.lat],
    [sw.lon, sw.lat],
  ];
}

export function bboxForQuad(quad: AreaQuad): AreaBbox {
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const [lon, lat] of quad) {
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  return { west, south, east, north };
}

/** Height colour image for one downloaded area, built locally from its official heights. */
export function buildAreaColorsCanvas(heights: HeightGridData): HTMLCanvasElement {
  const bbox = bboxForQuad(quadForHeights(heights));
  const box: HeightBox = {
    n: heights.n,
    grid: heights.grid,
    validMask: heights.validMask,
    validCount: Math.round(heights.validRatio * heights.n * heights.n),
    min: heights.min,
    max: heights.max,
    bounds: bbox,
  };
  return buildHeightOverlay(box).canvas;
}

export function areaColorsInfo(heights: HeightGridData): OverlayInfo {
  return { min: heights.min, max: heights.max, interval: heights.contourInterval };
}

/** PNG image of the height colours for a downloaded area, or null when the browser cannot make it. */
export function areaColorsBlob(heights: HeightGridData): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      const canvas = buildAreaColorsCanvas(heights);
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}
