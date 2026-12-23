export type Category = 'mountain' | 'lake' | 'town' | 'nature' | 'pin';

export type PlaceSource = 'curated' | 'search' | 'map' | 'geolocation' | 'url' | 'summit';

export interface Place {
  id: string;
  name: string;
  localName?: string;
  aliases?: string[];
  lat: number;
  lon: number;
  category: Category;
  region: string;
  description: string;
  knownHeight?: number;
  featured?: boolean;
  featuredRank?: number;
  /** Meters east of the selected point for the default 4 km view. Scales with area. */
  offsetE?: number;
  /** Meters north of the selected point for the default 4 km view. Scales with area. */
  offsetN?: number;
  source?: PlaceSource;
}

/** A base map or 3D surface. Height colours are a separate on/off layer, not a surface. */
export type SurfaceStyle = 'aerial' | 'lidar' | 'historic';
/** Everything that can be draped over the 3D land: a base surface or the coloured height relief. */
export type TerrainSurface = SurfaceStyle | 'heights';
export type AreaPreset = 'wide' | 'balanced' | 'close';
export type ExagPreset = 'natural' | 'clear' | 'bold';
export type AppMode = 'explore' | 'relic' | 'hiking';
export type ViewKind = 'map' | '3d';

export const MODE_META: Record<AppMode, { label: string; short: string; blurb: string }> = {
  explore: {
    label: 'Explore',
    short: 'Explore',
    blurb: 'The official map of Bavaria, with 3D land when you want it.',
  },
  relic: {
    label: 'Relic hunting',
    short: 'Relic',
    blurb: 'Close-up LiDAR relief with height colours and contours for earthworks, old roads and buildings.',
  },
  hiking: {
    label: 'Hiking',
    short: 'Hiking',
    blurb: 'Aerial photos with summit markers across Bavaria.',
  },
};

export const APP_MODES: AppMode[] = ['explore', 'relic', 'hiking'];

export const AREA_HALF_METERS: Record<AreaPreset, number> = {
  wide: 3000,
  balanced: 2000,
  close: 1200,
};

export const AREA_LABEL: Record<AreaPreset, string> = {
  wide: '6 × 6 km',
  balanced: '4 × 4 km',
  close: '2.4 × 2.4 km',
};

export const AREA_SHORT: Record<AreaPreset, string> = {
  wide: 'Wide',
  balanced: 'Balanced',
  close: 'Close-up',
};

export const EXAGGERATION: Record<ExagPreset, number> = {
  natural: 1,
  clear: 1.6,
  bold: 2.5,
};

export const EXAG_LABEL: Record<ExagPreset, string> = {
  natural: 'Natural ×1',
  clear: 'Clear ×1.6',
  bold: 'Bold ×2.5',
};

export const EXAG_SHORT: Record<ExagPreset, string> = {
  natural: 'Natural',
  clear: 'Clear',
  bold: 'Bold',
};

export const STYLE_META: Record<SurfaceStyle, { label: string; short: string; blurb: string }> = {
  aerial: { label: 'Aerial photo', short: 'Aerial', blurb: 'Official 20 cm photos' },
  lidar: { label: 'LiDAR relief', short: 'LiDAR', blurb: 'Slopes and earthworks' },
  historic: { label: 'Historical map', short: 'Historic', blurb: 'Old survey maps, 1808–1864' },
};

export const COLORS_META = {
  label: 'Height colours',
  short: 'Colours',
  blurb: 'Colour scale and contour lines, the same in every mode',
};

export interface UTM {
  e: number;
  n: number;
}

export interface GeoBounds {
  minE: number;
  minN: number;
  maxE: number;
  maxN: number;
  areaMeters: number;
}

export interface HeightGridData {
  n: number;
  /** Row-major heights in meters, north to south, west to east. Missing values are filled smoothly. */
  grid: Float32Array;
  /** 1 where the official service returned a height, 0 outside Bavaria. */
  validMask: Uint8Array;
  min: number;
  max: number;
  validRatio: number;
  bounds: GeoBounds;
  viewCenterE: number;
  viewCenterN: number;
  pinUtmE: number;
  pinUtmN: number;
  pinHeight: number | null;
  centerHeight: number;
  hasMissing: boolean;
  fetchedAt: number;
  contourInterval: number;
}

export interface TerrainTextures {
  aerial?: HTMLCanvasElement;
  lidar?: HTMLCanvasElement;
  historic?: HTMLCanvasElement;
  heights?: HTMLCanvasElement;
}

export interface TerrainPayload {
  key: string;
  placeKey: string;
  area: AreaPreset;
  heights: HeightGridData;
  textures: TerrainTextures;
  hasAerial: boolean;
  hasRelief: boolean;
  hasHistoric: boolean;
  /** Surfaces whose image service failed for this view, so we do not retry in a loop. */
  surfaceFailed?: Partial<Record<TerrainSurface, boolean>>;
}

/** A rectangular height grid in WGS84 bounds, used for coloured relief on the 2D map. */
export interface HeightBox {
  n: number;
  grid: Float32Array;
  validMask: Uint8Array;
  validCount: number;
  min: number;
  max: number;
  bounds: { west: number; south: number; east: number; north: number };
  contourInterval: number;
  fetchedAt: number;
}

export interface OverlayInfo {
  min: number;
  max: number;
  interval: number;
}

export interface ProbeInfo {
  height: number;
  lat: number;
  lon: number;
}

export type ToastTone = 'info' | 'error' | 'success';

export interface ToastData {
  id: number;
  message: string;
  tone: ToastTone;
}
