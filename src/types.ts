export type Category = 'mountain' | 'lake' | 'town' | 'nature' | 'pin';

export type PlaceSource = 'curated' | 'search' | 'map' | 'geolocation' | 'url';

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

export type SurfaceStyle = 'aerial' | 'lidar' | 'historic' | 'heights';
export type AreaPreset = 'wide' | 'balanced' | 'close';
export type ExagPreset = 'natural' | 'clear' | 'bold';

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
  heights: { label: 'Height colors', short: 'Colors', blurb: 'Color scale and contour lines' },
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
  heights: HTMLCanvasElement;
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
