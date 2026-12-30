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
  /** Meters east of the selected point for the default 8 km view. Scales with area. */
  offsetE?: number;
  /** Meters north of the selected point for the default 8 km view. Scales with area. */
  offsetN?: number;
  source?: PlaceSource;
}

/** A base map or 3D surface. Height colours are a separate on/off layer, not a surface. */
export type SurfaceStyle = 'aerial' | 'lidar' | 'historic';
/** Everything that can be draped over the 3D land: a base surface or the coloured height relief. */
export type TerrainSurface = SurfaceStyle | 'heights';
export type AreaPreset = 'wide' | 'balanced' | 'close';
export type ExagPreset = 'natural' | 'clear' | 'bold';
export type ViewKind = 'map' | '3d';

/** Two surfaces shown side by side with a divider you can pull: left and right. */
export interface CompareState {
  left: SurfaceStyle;
  right: SurfaceStyle;
}

export const AREA_HALF_METERS: Record<AreaPreset, number> = {
  wide: 6000,
  balanced: 4000,
  close: 2500,
};

export const AREA_LABEL: Record<AreaPreset, string> = {
  wide: '12 × 12 km',
  balanced: '8 × 8 km',
  close: '5 × 5 km',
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
  blurb: 'Natural colours from green valleys to rock summits, with contour lines over any map',
};

export const MONUMENTS_META = {
  label: 'Bodendenkmäler & Naturdenkmäler',
  short: 'Monuments',
  blurb: 'Official archaeological sites and natural monuments over every map',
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
  placeKey: string;
  /** Key of the terrain request (place and area), used to find downloaded areas. */
  cacheKey?: string;
  /** True when the heights and images came from a downloaded area in this browser. */
  downloaded?: boolean;
  /** A sharper version of the same land arrived: keep the camera where it is. */
  quiet?: boolean;
  area: AreaPreset;
  heights: HeightGridData;
  textures: TerrainTextures;
  /** Sharp tiles per photo surface, shown from the middle outwards over the quick base image. */
  details?: Partial<Record<SurfaceStyle, SurfaceDetail>>;
  /** Surfaces whose image service failed for this view, so we do not retry in a loop. */
  surfaceFailed?: Partial<Record<TerrainSurface, boolean>>;
}

/** One sharp 1024 px tile of a photo surface. */
export interface DetailTile {
  col: number;
  row: number;
  canvas: HTMLCanvasElement;
}

/** The quick base image of a photo surface plus the sharp tiles that arrived so far. */
export interface SurfaceDetail {
  base: HTMLCanvasElement;
  tiles: DetailTile[];
}

/** Stages of a progressive 3D load: quick first land, sharper tiles or colours, finer heights. */
export type TerrainStage = 'first' | 'refine' | 'texture';
export type TerrainProgress = (payload: TerrainPayload, stage: TerrainStage) => void;

/** A rectangular height grid in WGS84 bounds, used for coloured relief on the 2D map. */
export interface HeightBox {
  n: number;
  grid: Float32Array;
  validMask: Uint8Array;
  validCount: number;
  min: number;
  max: number;
  bounds: { west: number; south: number; east: number; north: number };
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

/** Official site data for one spot: a Boden- or Naturdenkmal from the WMS feature info. */
export type MonumentKind = 'bodendenkmal' | 'naturdenkmal';

export interface MonumentInfo {
  kind: MonumentKind;
  id: string | null;
  name: string | null;
  description: string | null;
  status: string | null;
  areaHa: string | null;
  shape: string | null;
}

/** All data shown in a spot card for a clicked pin, a 3D probe or the centre target. */
export interface SpotReport {
  lat: number;
  lon: number;
  /** Name of a chosen place, city or summit (temporary pins only). */
  name?: string | null;
  /** Short kind and region line under the name. */
  detail?: string | null;
  height: number | null;
  heightStatus: 'loading' | 'ready' | 'none' | 'error';
  placeName: string | null;
  county: string | null;
  placeStatus: 'loading' | 'ready' | 'none';
  monuments: MonumentInfo[];
  monumentsStatus: 'off' | 'loading' | 'ready' | 'error';
}

export type ToastTone = 'info' | 'error' | 'success';

export interface ToastData {
  id: number;
  message: string;
  tone: ToastTone;
}
