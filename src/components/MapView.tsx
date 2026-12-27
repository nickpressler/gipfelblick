import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Map as MapLibreMap, Marker, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { CircleAlert, GripVertical } from 'lucide-react';
import type { CompareState, OverlayInfo, Place, SpotReport, SurfaceStyle } from '../types';
import { STYLE_META } from '../types';
import { SpotCard } from './SpotCard';
import { CITIES, CITY_MIN_ZOOM, type City } from '../data/cities';
import {
  LAYER_BODENDENKMAL,
  LAYERS_NATURDENKMAL,
  WMS_BODENDENKMAL,
  WMS_DOP20,
  WMS_HISTORIC,
  WMS_NATURDENKMAL,
  WMS_RELIEF,
  fetchHeightGridForBounds,
} from '../lib/api';
import { getArea } from '../lib/areaCache';
import {
  areaColorsInfo,
  bboxForQuad,
  areaColorsBlob,
  quadForHeights,
  type AreaBbox,
  type AreaQuad,
} from '../lib/areaImages';
import { buildHeightOverlay } from '../lib/heightOverlay';
import type { MeasureMode, MeasurePoint } from '../lib/measure';
import type { MapViewport } from '../lib/projects';
import { loadSummits, summitsInBounds, type Summit } from '../lib/summits';

export interface FlyRequest {
  /** Target centre in WGS84. Leave out to keep the current map centre. */
  lon?: number;
  lat?: number;
  zoom?: number;
  /** Map corners to fit, used to show a whole measurement. */
  bounds?: [[number, number], [number, number]];
  token: number;
}

export interface InitialMapView {
  fitBavaria: boolean;
  lon: number;
  lat: number;
  zoom: number;
  /** Map corners to fit when a measurement link opens. */
  bounds?: [[number, number], [number, number]];
}

interface MapViewProps {
  /** False while the 3D view is showing; the map keeps its state and pauses its work. */
  active: boolean;
  place: Place;
  style: SurfaceStyle;
  /** Height colours layer on top of the chosen surface. */
  colors: boolean;
  /** Official Bodendenkmäler and Naturdenkmäler layer over every map. */
  monuments: boolean;
  /** When set, the map is split: left surface on the left, right surface on the right. */
  compare: CompareState | null;
  /** Key of the downloaded map section for this place and area, or null when it is not stored. */
  downloadKey: string | null;
  initialView: InitialMapView;
  flyRequest: FlyRequest | null;
  measureActive: boolean;
  measureMode: MeasureMode;
  measurePoints: MeasurePoint[];
  /** Temporary spot under the last map click, with its live data. */
  spot: SpotReport | null;
  onPick(lat: number, lon: number, zoom: number): void;
  onSpotClose(): void;
  onSummitPick(summit: Summit): void;
  onCityPick(city: City): void;
  onMeasurePoint(lat: number, lon: number): void;
  /** A measure point was dragged to a new spot. */
  onMeasureMove(index: number, lat: number, lon: number): void;
  onOverlayInfo(info: OverlayInfo | null): void;
  onOverlayLoading(loading: boolean): void;
  onOverlayError(): void;
  /** Reports the current 2D map centre and zoom after each move. */
  onViewport(view: MapViewport): void;
  onSplitChange?(split: number): void;
}

type LngLatBox = [[number, number], [number, number], [number, number], [number, number]];

interface CachedOverlay {
  url: string;
  coordinates: LngLatBox;
  info: OverlayInfo;
}

interface MapApi {
  syncLayers(): void;
  syncDownloaded(): void;
  scheduleRefresh(delay?: number): void;
  refreshOverlay(): void;
  refreshSummits(): void;
  refreshCities(): void;
  refreshMeasure(): void;
  syncCompare(): void;
}

/** Images of one downloaded section, ready to show on the 2D map. */
interface DownloadedOverlay {
  key: string;
  quad: AreaQuad;
  bbox: AreaBbox;
  urls: { aerial?: string; lidar?: string; historic?: string };
  colors?: { url: string; coordinates: LngLatBox; info: OverlayInfo; bbox: AreaBbox };
}

const DL_STYLES: SurfaceStyle[] = ['aerial', 'lidar', 'historic'];
const dlLayerId = (style: SurfaceStyle) => `dl-${style}`;
const DL_WMS_PX = 1024;
/** Summits only show in close-up views. */
const SUMMIT_MIN_ZOOM = 13.4;
const CITY_LABEL_EM: Record<number, number> = { 1: 8.2, 2: 7.3, 3: 6.8, 4: 6.2, 5: 5.8 };

function revokeDownloaded(dl: DownloadedOverlay | null): void {
  if (!dl) return;
  for (const style of DL_STYLES) {
    const url = dl.urls[style];
    if (url) URL.revokeObjectURL(url);
  }
  if (dl.colors?.url) URL.revokeObjectURL(dl.colors.url);
}

const BAVARIA_BOUNDS: [[number, number], [number, number]] = [
  [8.85, 47.2],
  [13.9, 50.58],
];
const MAX_BOUNDS: [[number, number], [number, number]] = [
  [8.2, 46.75],
  [14.6, 50.95],
];
// Clamp height requests to the area that official data can cover (Bavaria plus a small margin).
const DATA_WEST = 8.7;
const DATA_EAST = 14.05;
const DATA_SOUTH = 47.1;
const DATA_NORTH = 50.72;

/** Zoom at which the historical surface switches from Positionsblätter to Uraufnahme. */
const HIST_SPLIT_ZOOM = 15.4;
const OVERLAY_N = 97;
const MAX_OVERLAY_CACHE = 6;
const EMPTY_GEOJSON = { type: 'FeatureCollection', features: [] };

// MapLibre's worker is a separate file. Point it at the URL the bundler emits, so GeoJSON
// sources (the measure line, area and points) also work in the built app.
setWorkerUrl(maplibreWorkerUrl);

/** Free space to keep around a fitted measurement: the measure panel sits at the bottom. */
function fitPadding(): { top: number; bottom: number; left: number; right: number } {
  const narrow = typeof window !== 'undefined' && window.innerWidth <= 900;
  return narrow ? { top: 118, bottom: 200, left: 22, right: 22 } : { top: 96, bottom: 140, left: 56, right: 56 };
}

// Each 512 px map tile asks for a 1024 px image, so the aerial photo and LiDAR relief stay
// sharp on the 2D map even when zoomed out and on high-density screens.
function wmsTileUrl(base: string, layer: string): string {
  return (
    `${base}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=` +
    `&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=${DL_WMS_PX}&HEIGHT=${DL_WMS_PX}&FORMAT=image/jpeg&TRANSPARENT=FALSE`
  );
}

// Transparent official overlay tiles for the monument layer. 512 px images keep the official
// point symbols at their intended size, over any surface and over the height colours.
function wmsOverlayTileUrl(base: string, layers: string): string {
  return (
    `${base}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layers}&STYLES=` +
    `&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=512&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE`
  );
}

function buildStyle(): Record<string, unknown> {
  const raster = (opacity = 1, extra: Record<string, unknown> = {}) => ({
    'raster-fade-duration': 120,
    'raster-opacity': opacity,
    'raster-resampling': 'linear',
    ...extra,
  });
  return {
    version: 8,
    sources: {
      dop20: { type: 'raster', tiles: [wmsTileUrl(WMS_DOP20, 'by_dop20c')], tileSize: 512, minzoom: 0, maxzoom: 20 },
      relief: {
        type: 'raster',
        tiles: [wmsTileUrl(WMS_RELIEF, 'by_relief_schraeglicht')],
        tileSize: 512,
        minzoom: 0,
        maxzoom: 20,
      },
      'hist-pos': {
        type: 'raster',
        tiles: [wmsTileUrl(WMS_HISTORIC, 'by_histkarten')],
        tileSize: 512,
        minzoom: 0,
        maxzoom: 20,
      },
      'hist-ur': {
        type: 'raster',
        tiles: [wmsTileUrl(WMS_HISTORIC, 'by_uraufnahme')],
        tileSize: 512,
        minzoom: 0,
        maxzoom: 20,
      },
      'monument-boden': {
        type: 'raster',
        tiles: [wmsOverlayTileUrl(WMS_BODENDENKMAL, LAYER_BODENDENKMAL)],
        tileSize: 512,
        minzoom: 0,
        maxzoom: 20,
      },
      'monument-natur': {
        type: 'raster',
        tiles: [wmsOverlayTileUrl(WMS_NATURDENKMAL, LAYERS_NATURDENKMAL)],
        tileSize: 512,
        minzoom: 0,
        maxzoom: 20,
      },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#e7e1d4' } },
      { id: 'dop20', type: 'raster', source: 'dop20', layout: { visibility: 'none' }, paint: raster() },
      { id: 'relief', type: 'raster', source: 'relief', layout: { visibility: 'none' }, paint: raster(1, { 'raster-contrast': 0.1, 'raster-brightness-min': 0.03, 'raster-brightness-max': 0.99 }) },
      { id: 'hist-pos', type: 'raster', source: 'hist-pos', layout: { visibility: 'none' }, paint: raster() },
      { id: 'hist-ur', type: 'raster', source: 'hist-ur', layout: { visibility: 'none' }, paint: raster() },
      {
        id: 'monument-boden',
        type: 'raster',
        source: 'monument-boden',
        layout: { visibility: 'none' },
        paint: raster(1, { 'raster-fade-duration': 0 }),
      },
      {
        id: 'monument-natur',
        type: 'raster',
        source: 'monument-natur',
        layout: { visibility: 'none' },
        paint: raster(1, { 'raster-fade-duration': 0 }),
      },
    ],
  };
}

function setVisOn(map: MapLibreMap, id: string, visible: boolean): void {
  try {
    const want = visible ? 'visible' : 'none';
    if (map.getLayoutProperty(id, 'visibility') !== want) map.setLayoutProperty(id, 'visibility', want);
  } catch {
    // Layer may not exist yet while the style is still loading.
  }
}

/** Show exactly one base surface on a map: aerial photo, LiDAR relief or historical map. */
function applyLook(map: MapLibreMap, look: SurfaceStyle, zoom: number): void {
  setVisOn(map, 'dop20', look === 'aerial');
  setVisOn(map, 'relief', look === 'lidar');
  const hist = look === 'historic';
  const wantUr = hist && zoom >= HIST_SPLIT_ZOOM;
  setVisOn(map, 'hist-pos', hist && !wantUr);
  setVisOn(map, 'hist-ur', wantUr);
}

/** Show or hide the official monument overlays on one map. */
function applyMonuments(map: MapLibreMap, visible: boolean): void {
  setVisOn(map, 'monument-boden', visible);
  setVisOn(map, 'monument-natur', visible);
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode the height colours.'));
    }, 'image/png');
  });
}

function makePinElement(): HTMLDivElement {
  const pinEl = document.createElement('div');
  pinEl.className = 'map-pin';
  pinEl.setAttribute('aria-hidden', 'true');
  const pulse = document.createElement('span');
  pulse.className = 'map-pin__pulse';
  const dot = document.createElement('span');
  dot.className = 'map-pin__dot';
  pinEl.append(pulse, dot);
  return pinEl;
}

/**
 * The main 2D map: official WMS imagery you can pan and zoom freely across Bavaria, city
 * and summit markers, the optional height colour overlay, the measure line or area, and a
 * split view that compares two surfaces with a divider you can pull left and right.
 */
export function MapView({
  active,
  place,
  style,
  colors,
  monuments,
  compare,
  downloadKey,
  initialView,
  flyRequest,
  measureActive,
  measureMode,
  measurePoints,
  spot,
  onPick,
  onSpotClose,
  onSummitPick,
  onCityPick,
  onMeasurePoint,
  onMeasureMove,
  onOverlayInfo,
  onOverlayLoading,
  onOverlayError,
  onViewport,
  onSplitChange,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const compareContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const compareMapRef = useRef<MapLibreMap | null>(null);
  const pinRef = useRef<Marker | null>(null);
  const comparePinRef = useRef<Marker | null>(null);
  const spotPopupRef = useRef<Popup | null>(null);
  const spotPinMarkerRef = useRef<Marker | null>(null);
  // One element holds the React popup card and is moved with the temporary spot marker.
  const [spotHost] = useState<HTMLDivElement>(() => {
    const el = document.createElement('div');
    el.className = 'spot-popup-anchor';
    if (typeof window !== 'undefined') {
      // Do not start a map drag or zoom when the pointer is on the popup card.
      const stop = (event: Event) => event.stopPropagation();
      el.addEventListener('pointerdown', stop);
      el.addEventListener('wheel', stop, { passive: true });
    }
    return el;
  });
  const summitMarkersRef = useRef<Marker[]>([]);
  const compareSummitMarkersRef = useRef<Marker[]>([]);
  const cityMarkersRef = useRef<Marker[]>([]);
  const compareCityMarkersRef = useRef<Marker[]>([]);
  const measureHandlesRef = useRef<Marker[]>([]);
  const summitSeqRef = useRef(0);
  const citySeqRef = useRef(0);
  const styleReadyRef = useRef(false);
  const compareReadyRef = useRef(false);
  const overlayLayerRef = useRef(false);
  const overlaySeqRef = useRef(0);
  const overlayAbortRef = useRef<AbortController | null>(null);
  const overlayTimerRef = useRef<number | null>(null);
  const overlayCacheRef = useRef<Map<string, CachedOverlay>>(new Map());
  const apiRef = useRef<MapApi | null>(null);
  const downloadRef = useRef<DownloadedOverlay | null>(null);
  const downloadSeqRef = useRef(0);
  const splitDragRef = useRef(false);
  const splitRef = useRef(0.5);
  const [split, setSplit] = useState(0.5);
  splitRef.current = split;
  const [failed, setFailed] = useState(false);

  const propsRef = useRef({
    active,
    style,
    colors,
    monuments,
    compare,
    measureActive,
    measureMode,
    onPick,
    onSummitPick,
    onCityPick,
    onMeasurePoint,
    onMeasureMove,
    onOverlayInfo,
    onOverlayLoading,
    onOverlayError,
    onViewport,
  });
  propsRef.current = {
    active,
    style,
    colors,
    monuments,
    compare,
    measureActive,
    measureMode,
    onPick,
    onSummitPick,
    onCityPick,
    onMeasurePoint,
    onMeasureMove,
    onOverlayInfo,
    onOverlayLoading,
    onOverlayError,
    onViewport,
  };

  const measurePointsRef = useRef<MeasurePoint[]>(measurePoints);
  measurePointsRef.current = measurePoints;

  const initialRef = useRef(initialView);
  const placeRef = useRef(place);
  placeRef.current = place;

  // Mount once: create the map, pin, overlay, marker and measure logic.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const initial = initialRef.current;

    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container,
        center: [initial.lon, initial.lat],
        zoom: initial.zoom,
        minZoom: 6,
        maxZoom: 19,
        maxBounds: MAX_BOUNDS,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        renderWorldCopies: false,
        fadeDuration: 130,
        style: buildStyle() as never,
      });
    } catch (err) {
      console.error('Map failed to start', err);
      setFailed(true);
      return;
    }
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: true, visualizePitch: false }), 'bottom-right');

    const syncHist = () => {
      if (!styleReadyRef.current) return;
      const current = propsRef.current;
      const look = current.compare ? current.compare.right : current.style;
      const hist = look === 'historic';
      const wantUr = hist && map.getZoom() >= HIST_SPLIT_ZOOM;
      setVisOn(map, 'hist-pos', hist && !wantUr);
      setVisOn(map, 'hist-ur', wantUr);
    };

    const syncCompareFromMain = () => {
      const cm = compareMapRef.current;
      if (!cm || !compareReadyRef.current) return;
      cm.jumpTo({
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      });
    };

    const syncLayers = () => {
      if (!styleReadyRef.current) return;
      const current = propsRef.current;
      const mainLook = current.compare ? current.compare.right : current.style;
      applyLook(map, mainLook, map.getZoom());
      const showMonuments = current.monuments && current.active;
      applyMonuments(map, showMonuments);
      if (overlayLayerRef.current) setVisOn(map, 'height-overlay', current.colors && !current.compare);
      const cm = compareMapRef.current;
      if (cm && compareReadyRef.current && current.compare) {
        applyLook(cm, current.compare.left, map.getZoom());
        applyMonuments(cm, showMonuments);
      }
      syncDownloaded();
    };

    const applyOverlay = (entry: CachedOverlay) => {
      if (!styleReadyRef.current) return;
      const current = propsRef.current;
      if (!overlayLayerRef.current) {
        map.addSource('height-overlay', { type: 'image', url: entry.url, coordinates: entry.coordinates });
        // Height colours sit above the base surface but below the monument overlays.
        const before = map.getLayer('monument-boden')
          ? 'monument-boden'
          : map.getLayer('measure-area')
            ? 'measure-area'
            : undefined;
        map.addLayer(
          {
            id: 'height-overlay',
            type: 'raster',
            source: 'height-overlay',
            paint: {
              'raster-opacity': 1,
              'raster-fade-duration': 0,
              'raster-resampling': 'linear',
            },
          } as never,
          before,
        );
        overlayLayerRef.current = true;
      } else {
        const source = map.getSource('height-overlay') as unknown as
          | { updateImage(options: { url: string; coordinates: LngLatBox }): void }
          | undefined;
        source?.updateImage({ url: entry.url, coordinates: entry.coordinates });
      }
      setVisOn(map, 'height-overlay', current.colors && !current.compare);
      current.onOverlayInfo(entry.info);
      current.onOverlayLoading(false);
    };

    const refreshOverlay = async () => {
      const current = propsRef.current;
      if (!current.active || !current.colors || current.compare || !styleReadyRef.current) return;
      const bounds = map.getBounds();
      const west = Math.max(DATA_WEST, bounds.getWest());
      const east = Math.min(DATA_EAST, bounds.getEast());
      const south = Math.max(DATA_SOUTH, bounds.getSouth());
      const north = Math.min(DATA_NORTH, bounds.getNorth());
      if (!(east - west > 0.0006 && north - south > 0.0006)) return;

      // A downloaded section carries its own height colour image: use it when it fills most
      // of the view, or always when offline. No height request is sent for it.
      const dl = downloadRef.current;
      if (dl?.colors) {
        const b = dl.colors.bbox;
        const overlapW = Math.min(east, b.east) - Math.max(west, b.west);
        const overlapH = Math.min(north, b.north) - Math.max(south, b.south);
        const intersects = overlapW > 0 && overlapH > 0;
        const covers = overlapW >= (east - west) * 0.5 && overlapH >= (north - south) * 0.5;
        if (intersects && (covers || !navigator.onLine)) {
          overlaySeqRef.current++;
          overlayAbortRef.current?.abort();
          applyOverlay({ url: dl.colors.url, coordinates: dl.colors.coordinates, info: dl.colors.info });
          return;
        }
      }

      const key = `${west.toFixed(6)}|${south.toFixed(6)}|${east.toFixed(6)}|${north.toFixed(6)}`;
      const seq = ++overlaySeqRef.current;
      overlayAbortRef.current?.abort();

      const cached = overlayCacheRef.current.get(key);
      if (cached) {
        applyOverlay(cached);
        return;
      }

      const controller = new AbortController();
      overlayAbortRef.current = controller;
      current.onOverlayLoading(true);
      try {
        const box = await fetchHeightGridForBounds({ west, south, east, north }, OVERLAY_N, controller.signal);
        if (controller.signal.aborted || seq !== overlaySeqRef.current) return;
        if (box.validCount === 0) {
          if (overlayLayerRef.current) setVisOn(map, 'height-overlay', false);
          current.onOverlayInfo(null);
          current.onOverlayLoading(false);
          return;
        }
        const built = buildHeightOverlay(box);
        // Encode the PNG off the main thread so the map keeps moving smoothly.
        const blob = await canvasToBlob(built.canvas);
        if (controller.signal.aborted || seq !== overlaySeqRef.current) return;
        const coordinates: LngLatBox = [
          [west, north],
          [east, north],
          [east, south],
          [west, south],
        ];
        const entry: CachedOverlay = {
          url: URL.createObjectURL(blob),
          coordinates,
          info: built.info,
        };
        const cache = overlayCacheRef.current;
        cache.set(key, entry);
        while (cache.size > MAX_OVERLAY_CACHE) {
          const firstKey = cache.keys().next().value as string | undefined;
          if (firstKey === undefined) break;
          const old = cache.get(firstKey);
          cache.delete(firstKey);
          if (old) URL.revokeObjectURL(old.url);
        }
        applyOverlay(entry);
      } catch {
        if (controller.signal.aborted || seq !== overlaySeqRef.current) return;
        current.onOverlayLoading(false);
        current.onOverlayError();
      }
    };

    const allMaps = (): MapLibreMap[] => {
      const list: MapLibreMap[] = [map];
      const cm = compareMapRef.current;
      if (cm && compareReadyRef.current) list.push(cm);
      return list;
    };

    let appliedDlKey: string | null = null;

    const removeDownloadedLayers = (target: MapLibreMap) => {
      for (const style of DL_STYLES) {
        const id = dlLayerId(style);
        try {
          if (target.getLayer(id)) target.removeLayer(id);
          if (target.getSource(id)) target.removeSource(id);
        } catch {
          // The style may still be loading.
        }
      }
    };

    // Downloaded images sit under the live map tiles: they show at once as a fast preview, and
    // when offline they are the map itself for the downloaded section.
    const syncDownloadedFor = (target: MapLibreMap, ready: boolean, look: SurfaceStyle | undefined) => {
      if (!ready) return;
      const dl = downloadRef.current;
      if (!dl || !look) {
        removeDownloadedLayers(target);
        return;
      }
      for (const style of DL_STYLES) {
        const id = dlLayerId(style);
        const url = dl.urls[style];
        try {
          if (!url) {
            if (target.getLayer(id)) target.removeLayer(id);
            if (target.getSource(id)) target.removeSource(id);
            continue;
          }
          if (!target.getSource(id)) {
            target.addSource(id, { type: 'image', url, coordinates: dl.quad } as never);
            target.addLayer(
              {
                id,
                type: 'raster',
                source: id,
                paint: { 'raster-opacity': 1, 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
              } as never,
              target.getLayer('dop20') ? 'dop20' : undefined,
            );
          }
          setVisOn(target, id, style === look);
        } catch {
          // Skip a layer the style cannot take yet; the next sync adds it.
        }
      }
    };

    const syncDownloaded = () => {
      const current = propsRef.current;
      const key = downloadRef.current?.key ?? null;
      if (key !== appliedDlKey) {
        for (const target of allMaps()) removeDownloadedLayers(target);
        appliedDlKey = key;
      }
      const mainLook = current.compare ? current.compare.right : current.style;
      syncDownloadedFor(map, styleReadyRef.current, mainLook);
      const cm = compareMapRef.current;
      if (cm) syncDownloadedFor(cm, compareReadyRef.current, current.compare?.left);
    };

    const clearMarkers = (ref: { current: Marker[] }) => {
      for (const marker of ref.current) marker.remove();
      ref.current = [];
    };

    const addSummitMarkers = (target: MapLibreMap, list: Summit[], store: { current: Marker[] }) => {
      for (const summit of list) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'summit-marker';
        el.title = `${summit.name}${summit.ele != null ? ` · ${summit.ele.toLocaleString('en-US')} m` : ''}`;
        el.setAttribute(
          'aria-label',
          `Summit ${summit.name}${summit.ele != null ? `, ${summit.ele} meters` : ''}. Show this summit.`,
        );
        const label = document.createElement('span');
        label.className = 'summit-marker__label';
        const nameEl = document.createElement('strong');
        nameEl.textContent = summit.name;
        label.appendChild(nameEl);
        if (summit.ele != null) {
          const eleEl = document.createElement('em');
          eleEl.textContent = `${summit.ele.toLocaleString('en-US')} m`;
          label.appendChild(eleEl);
        }
        const dot = document.createElement('span');
        dot.className = 'summit-marker__dot';
        el.append(label, dot);
        el.addEventListener('click', (event) => {
          event.stopPropagation();
          propsRef.current.onSummitPick(summit);
        });
        const marker = new Marker({ element: el, anchor: 'bottom' }).setLngLat([summit.lon, summit.lat]).addTo(target);
        store.current.push(marker);
      }
    };

    const refreshSummits = async () => {
      const seq = ++summitSeqRef.current;
      if (!styleReadyRef.current) return;
      if (propsRef.current.measureActive) {
        clearMarkers(summitMarkersRef);
        clearMarkers(compareSummitMarkersRef);
        return;
      }
      const list = await loadSummits();
      if (seq !== summitSeqRef.current || propsRef.current.measureActive) return;
      clearMarkers(summitMarkersRef);
      clearMarkers(compareSummitMarkersRef);
      if (list.length === 0) return;

      const zoom = map.getZoom();
      if (zoom < SUMMIT_MIN_ZOOM) return;
      const limit = zoom < 14 ? 14 : zoom < 15 ? 22 : zoom < 16 ? 34 : zoom < 17 ? 46 : 58;
      const bounds = map.getBounds();
      const padLon = (bounds.getEast() - bounds.getWest()) * 0.04;
      const padLat = (bounds.getNorth() - bounds.getSouth()) * 0.04;
      const items = summitsInBounds(
        {
          west: bounds.getWest() - padLon,
          east: bounds.getEast() + padLon,
          south: bounds.getSouth() - padLat,
          north: bounds.getNorth() + padLat,
        },
        limit,
      );
      for (const target of allMaps()) {
        addSummitMarkers(target, items, target === map ? summitMarkersRef : compareSummitMarkersRef);
      }
    };

    const addCityMarkers = (target: MapLibreMap, list: City[], store: { current: Marker[] }) => {
      for (const city of list) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `city-marker city-marker--t${city.tier}`;
        el.title = `${city.name} — show this city`;
        el.setAttribute('aria-label', `City ${city.name}. Show this city.`);
        const dot = document.createElement('span');
        dot.className = 'city-marker__dot';
        const label = document.createElement('span');
        label.className = 'city-marker__label';
        label.textContent = city.name;
        el.append(dot, label);
        el.addEventListener('click', (event) => {
          event.stopPropagation();
          propsRef.current.onCityPick(city);
        });
        const marker = new Marker({ element: el, anchor: 'center' }).setLngLat([city.lon, city.lat]).addTo(target);
        store.current.push(marker);
      }
    };

    const refreshCities = () => {
      const seq = ++citySeqRef.current;
      if (!styleReadyRef.current) return;
      clearMarkers(cityMarkersRef);
      clearMarkers(compareCityMarkersRef);
      const zoom = map.getZoom();
      if (zoom < CITY_MIN_ZOOM[1]) return;
      const bounds = map.getBounds();
      const padLon = (bounds.getEast() - bounds.getWest()) * 0.05;
      const padLat = (bounds.getNorth() - bounds.getSouth()) * 0.05;
      const width = container.clientWidth;
      const height = container.clientHeight;
      const placed: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
      const items: City[] = [];
      // CITIES is ordered big to small, so the most important names win when labels collide.
      for (const city of CITIES) {
        if (zoom < CITY_MIN_ZOOM[city.tier]) continue;
        if (
          city.lon < bounds.getWest() - padLon ||
          city.lon > bounds.getEast() + padLon ||
          city.lat < bounds.getSouth() - padLat ||
          city.lat > bounds.getNorth() + padLat
        ) {
          continue;
        }
        const p = map.project([city.lon, city.lat]);
        if (p.x < -60 || p.y < -20 || p.x > width + 160 || p.y > height + 20) continue;
        const box = {
          x0: p.x - 9,
          y0: p.y - 10,
          x1: p.x + 18 + city.name.length * CITY_LABEL_EM[city.tier],
          y1: p.y + 10,
        };
        if (placed.some((b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0)) {
          continue;
        }
        placed.push(box);
        items.push(city);
      }
      if (seq !== citySeqRef.current) return;
      for (const target of allMaps()) {
        addCityMarkers(target, items, target === map ? cityMarkersRef : compareCityMarkersRef);
      }
    };

    const setGeo = (id: string, data: unknown) => {
      for (const target of allMaps()) {
        const source = target.getSource(id) as GeoJSONSource | undefined;
        source?.setData(data as never);
      }
    };

    // One draggable handle on each measure point, so a placed point can be moved.
    const syncMeasureHandles = () => {
      const current = propsRef.current;
      const pts = measurePointsRef.current;
      const want = current.measureActive ? pts.length : 0;
      const handles = measureHandlesRef.current;
      while (handles.length > want) handles.pop()?.remove();
      while (handles.length < want) {
        const index = handles.length;
        const el = document.createElement('div');
        el.className = 'measure-handle';
        el.dataset.index = String(index);
        el.title = 'Drag to move this point';
        el.setAttribute('aria-label', `Point ${index + 1}. Drag to move.`);
        const handle = new Marker({ element: el, anchor: 'center', draggable: true });
        handle.on('dragstart', () => el.classList.add('is-dragging'));
        handle.on('drag', () => {
          const pos = handle.getLngLat();
          propsRef.current.onMeasureMove(Number(el.dataset.index), pos.lat, pos.lng);
        });
        handle.on('dragend', () => el.classList.remove('is-dragging'));
        handles.push(handle);
      }
      for (let i = 0; i < want; i++) {
        const p = pts[i];
        handles[i].setLngLat([p.lon, p.lat]);
        if (!handles[i].getElement().isConnected) handles[i].addTo(map);
      }
    };

    // Draw the measure line, polygon and corner points.
    const refreshMeasure = () => {
      if (!styleReadyRef.current) return;
      const current = propsRef.current;
      const pts = measurePointsRef.current;
      if (!current.measureActive || pts.length === 0) {
        setGeo('measure-line', EMPTY_GEOJSON);
        setGeo('measure-area', EMPTY_GEOJSON);
        setGeo('measure-points', EMPTY_GEOJSON);
        syncMeasureHandles();
        return;
      }
      const coords = pts.map((p) => [p.lon, p.lat]);
      const closed = current.measureMode === 'area' && coords.length >= 3;
      const lineCoords = closed ? [...coords, coords[0]] : coords;
      const feature = (geometry: unknown) => ({ type: 'Feature', properties: {}, geometry });
      setGeo('measure-line', lineCoords.length >= 2 ? feature({ type: 'LineString', coordinates: lineCoords }) : EMPTY_GEOJSON);
      setGeo(
        'measure-area',
        closed ? feature({ type: 'Polygon', coordinates: [[...coords, coords[0]]] }) : EMPTY_GEOJSON,
      );
      setGeo('measure-points', {
        type: 'FeatureCollection',
        features: pts.map((p, i) => ({
          type: 'Feature',
          properties: { i },
          geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        })),
      });
      syncMeasureHandles();
    };

    const reportViewport = () => {
      if (!styleReadyRef.current) return;
      const center = map.getCenter();
      propsRef.current.onViewport({ lat: center.lat, lon: center.lng, zoom: map.getZoom() });
    };

    const scheduleRefresh = (delay = 160) => {
      if (overlayTimerRef.current) window.clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = window.setTimeout(() => {
        overlayTimerRef.current = null;
        if (!styleReadyRef.current) return;
        syncLayers();
        const current = propsRef.current;
        if (current.active && current.colors && !current.compare) void refreshOverlay();
        void refreshSummits();
        refreshCities();
      }, delay);
    };

    const addMeasureLayers = (target: MapLibreMap) => {
      target.addSource('measure-area', { type: 'geojson', data: EMPTY_GEOJSON as never });
      target.addSource('measure-line', { type: 'geojson', data: EMPTY_GEOJSON as never });
      target.addSource('measure-points', { type: 'geojson', data: EMPTY_GEOJSON as never });
      target.addLayer({
        id: 'measure-area',
        type: 'fill',
        source: 'measure-area',
        paint: { 'fill-color': '#d9f36b', 'fill-opacity': 0.2 },
      });
      target.addLayer({
        id: 'measure-line-casing',
        type: 'line',
        source: 'measure-line',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#fbf8f1', 'line-width': 6.5, 'line-opacity': 0.92 },
      });
      target.addLayer({
        id: 'measure-line',
        type: 'line',
        source: 'measure-line',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#102a20', 'line-width': 2.8 },
      });
      target.addLayer({
        id: 'measure-points',
        type: 'circle',
        source: 'measure-points',
        paint: {
          'circle-radius': 5.5,
          'circle-color': '#d9f36b',
          'circle-stroke-color': '#102a20',
          'circle-stroke-width': 2.2,
        },
      });
    };

    const destroyCompare = () => {
      clearMarkers(compareSummitMarkersRef);
      clearMarkers(compareCityMarkersRef);
      comparePinRef.current?.remove();
      comparePinRef.current = null;
      compareReadyRef.current = false;
      if (compareMapRef.current) {
        compareMapRef.current.remove();
        compareMapRef.current = null;
      }
    };

    /** Create the second map when compare turns on, or drop it when compare turns off. */
    const syncCompare = () => {
      const current = propsRef.current;
      const el = compareContainerRef.current;
      if (current.compare && el) {
        if (!compareMapRef.current) {
          let cm: MapLibreMap;
          try {
            cm = new MapLibreMap({
              container: el,
              center: map.getCenter(),
              zoom: map.getZoom(),
              minZoom: 6,
              maxZoom: 19,
              maxBounds: MAX_BOUNDS,
              attributionControl: false,
              interactive: false,
              renderWorldCopies: false,
              fadeDuration: 130,
              style: buildStyle() as never,
            });
          } catch (err) {
            console.error('Compare map failed to start', err);
            return;
          }
          compareMapRef.current = cm;
          cm.on('load', () => {
            if (compareMapRef.current !== cm) return;
            compareReadyRef.current = true;
            const cur = propsRef.current;
            if (cur.compare) applyLook(cm, cur.compare.left, map.getZoom());
            applyMonuments(cm, cur.monuments && cur.active);
            addMeasureLayers(cm);
            cm.jumpTo({
              center: map.getCenter(),
              zoom: map.getZoom(),
              bearing: map.getBearing(),
              pitch: map.getPitch(),
            });
            comparePinRef.current = new Marker({ element: makePinElement(), anchor: 'center' })
              .setLngLat([placeRef.current.lon, placeRef.current.lat])
              .addTo(cm);
            refreshMeasure();
            void refreshSummits();
            refreshCities();
            syncDownloaded();
          });
        } else if (compareReadyRef.current) {
          applyLook(compareMapRef.current, current.compare.left, map.getZoom());
          applyMonuments(compareMapRef.current, current.monuments && current.active);
        }
      } else if (!current.compare) {
        destroyCompare();
      }
    };

    apiRef.current = {
      syncLayers,
      syncDownloaded,
      scheduleRefresh,
      refreshOverlay,
      refreshSummits,
      refreshCities,
      refreshMeasure,
      syncCompare,
    };

    map.on('load', () => {
      styleReadyRef.current = true;
      if (initial.bounds) {
        map.fitBounds(initial.bounds, { padding: fitPadding(), maxZoom: 17, duration: 0 });
      } else if (initial.fitBavaria) {
        map.fitBounds(BAVARIA_BOUNDS, { padding: 28, duration: 0 });
      }
      reportViewport();
      // Measure geometry sits above the height colours.
      addMeasureLayers(map);
      syncLayers();
      refreshMeasure();
      scheduleRefresh(0);
      syncCompare();
    });
    map.on('click', (event) => {
      const current = propsRef.current;
      const target = event.originalEvent.target;
      if (current.measureActive) {
        // A click on a drag handle must not add a new point.
        if (target instanceof Element && target.closest('.measure-handle')) return;
        current.onMeasurePoint(event.lngLat.lat, event.lngLat.lng);
        return;
      }
      // Clicks on the temporary spot popup must not drop a new pin.
      if (target instanceof Element && target.closest('.spot-popup-anchor')) return;
      current.onPick(event.lngLat.lat, event.lngLat.lng, map.getZoom());
    });
    map.on('move', () => {
      syncCompareFromMain();
    });
    map.on('moveend', () => {
      reportViewport();
      scheduleRefresh();
    });
    map.on('zoom', () => syncHist());

    // Pin marker follows the selected place.
    const marker = new Marker({ element: makePinElement(), anchor: 'center' })
      .setLngLat([placeRef.current.lon, placeRef.current.lat])
      .addTo(map);
    pinRef.current = marker;

    const observer = new ResizeObserver(() => {
      map.resize();
      compareMapRef.current?.resize();
      scheduleRefresh(240);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      if (overlayTimerRef.current) window.clearTimeout(overlayTimerRef.current);
      overlayAbortRef.current?.abort();
      overlaySeqRef.current++;
      summitSeqRef.current++;
      citySeqRef.current++;
      downloadSeqRef.current++;
      const dl = downloadRef.current;
      downloadRef.current = null;
      revokeDownloaded(dl);
      destroyCompare();
      clearMarkers(summitMarkersRef);
      clearMarkers(cityMarkersRef);
      clearMarkers(measureHandlesRef);
      spotPopupRef.current?.remove();
      spotPinMarkerRef.current?.remove();
      spotPopupRef.current = null;
      spotPinMarkerRef.current = null;
      for (const entry of overlayCacheRef.current.values()) URL.revokeObjectURL(entry.url);
      overlayCacheRef.current.clear();
      container.classList.remove('is-measuring');
      apiRef.current = null;
      pinRef.current = null;
      mapRef.current = null;
      styleReadyRef.current = false;
      overlayLayerRef.current = false;
      map.remove();
    };
    // Mount once; prop changes are handled by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // React to view, surface, colour, monument and compare changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (active) map.resize();
    const cm = compareMapRef.current;
    if (cm && active) cm.resize();
    apiRef.current?.syncLayers();
    if (active && colors && !compare) {
      apiRef.current?.refreshOverlay();
    } else if (!colors || compare) {
      overlayAbortRef.current?.abort();
      overlaySeqRef.current++;
      onOverlayInfo(null);
      onOverlayLoading(false);
    }
    apiRef.current?.refreshSummits();
    apiRef.current?.refreshCities();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, style, colors, monuments, compare]);

  // Load the images of a downloaded map section so the 2D map and its height colours use them.
  useEffect(() => {
    const seq = ++downloadSeqRef.current;
    if (!downloadKey) {
      const old = downloadRef.current;
      if (old) {
        downloadRef.current = null;
        revokeDownloaded(old);
        apiRef.current?.syncDownloaded();
        const current = propsRef.current;
        if (current.active && current.colors && !current.compare) apiRef.current?.refreshOverlay();
      }
      return;
    }
    if (downloadRef.current?.key === downloadKey) return;
    let cancelled = false;
    void (async () => {
      try {
        const record = await getArea(downloadKey);
        if (cancelled || seq !== downloadSeqRef.current) return;
        if (!record) return;
        const urls: DownloadedOverlay['urls'] = {};
        if (record.images.aerial) urls.aerial = URL.createObjectURL(record.images.aerial);
        if (record.images.lidar) urls.lidar = URL.createObjectURL(record.images.lidar);
        if (record.images.historic) urls.historic = URL.createObjectURL(record.images.historic);
        let colorsBlob: Blob | null = record.images.colors ?? null;
        if (!colorsBlob) {
          try {
            colorsBlob = await areaColorsBlob(record.heights);
          } catch {
            colorsBlob = null;
          }
        }
        if (cancelled || seq !== downloadSeqRef.current) {
          for (const style of DL_STYLES) {
            const url = urls[style];
            if (url) URL.revokeObjectURL(url);
          }
          return;
        }
        const quad = quadForHeights(record.heights);
        const bbox = bboxForQuad(quad);
        const colorsUrl = colorsBlob ? URL.createObjectURL(colorsBlob) : null;
        const next: DownloadedOverlay = {
          key: downloadKey,
          quad,
          bbox,
          urls,
          colors: colorsUrl
            ? { url: colorsUrl, coordinates: quad, info: areaColorsInfo(record.heights), bbox }
            : undefined,
        };
        const old = downloadRef.current;
        downloadRef.current = next;
        revokeDownloaded(old);
        apiRef.current?.syncDownloaded();
        const current = propsRef.current;
        if (current.active && current.colors && !current.compare) apiRef.current?.refreshOverlay();
      } catch {
        // A broken download is ignored here; the live map still works.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [downloadKey]);

  // Turn the split compare map on or off and apply the left surface.
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    api.syncCompare();
    api.syncLayers();
    api.refreshMeasure();
    api.refreshSummits();
    api.refreshCities();
    if (compare) {
      overlayAbortRef.current?.abort();
      overlaySeqRef.current++;
      onOverlayInfo(null);
      onOverlayLoading(false);
    } else if (active && colors) {
      api.refreshOverlay();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compare]);

  // Measure tool: crosshair cursor, no double-click zoom, no summit markers, redraw geometry.
  useEffect(() => {
    const container = containerRef.current;
    const map = mapRef.current;
    if (container) container.classList.toggle('is-measuring', measureActive);
    if (map) {
      if (measureActive) map.doubleClickZoom.disable();
      else map.doubleClickZoom.enable();
    }
    apiRef.current?.refreshMeasure();
    apiRef.current?.refreshSummits();
  }, [measureActive]);

  useEffect(() => {
    apiRef.current?.refreshMeasure();
  }, [measureMode, measurePoints]);

  // Pan or zoom when a place is chosen from search, the sidebar or a summit marker.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyRequest) return;
    map.stop();
    if (flyRequest.bounds) {
      map.fitBounds(flyRequest.bounds, { padding: fitPadding(), maxZoom: 17, duration: 900, essential: true });
    } else if (flyRequest.lon != null && flyRequest.lat != null) {
      map.flyTo({
        center: [flyRequest.lon, flyRequest.lat],
        zoom: flyRequest.zoom ?? Math.max(map.getZoom(), 13),
        speed: 1.5,
        curve: 1.35,
        essential: true,
      });
    } else if (flyRequest.zoom != null) {
      map.flyTo({
        center: map.getCenter(),
        zoom: Math.max(map.getZoom(), flyRequest.zoom),
        speed: 1.4,
        essential: true,
      });
    }
  }, [flyRequest]);

  // Move the pin when the place changes.
  useEffect(() => {
    pinRef.current?.setLngLat([place.lon, place.lat]);
    comparePinRef.current?.setLngLat([place.lon, place.lat]);
  }, [place.lat, place.lon]);

  // Temporary spot pin and info popup for a map click. The Popup keeps the card on its spot
  // while the map moves, and picks the side with room so it stays inside the view.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!spot) {
      spotPopupRef.current?.remove();
      spotPinMarkerRef.current?.remove();
      return;
    }
    if (!spotPinMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'map-spot';
      el.setAttribute('aria-hidden', 'true');
      const ring = document.createElement('span');
      ring.className = 'map-spot__ring';
      const dot = document.createElement('span');
      dot.className = 'map-spot__dot';
      ring.appendChild(dot);
      el.appendChild(ring);
      spotPinMarkerRef.current = new Marker({ element: el, anchor: 'center' });
    }
    if (!spotPopupRef.current) {
      spotPopupRef.current = new Popup({
        closeButton: false,
        closeOnClick: false,
        focusAfterOpen: false,
        offset: 17,
        maxWidth: 'none',
        className: 'spot-popup',
      });
    }
    spotPinMarkerRef.current.setLngLat([spot.lon, spot.lat]).addTo(map);
    spotPopupRef.current.setLngLat([spot.lon, spot.lat]).setDOMContent(spotHost).addTo(map);
    // Only the spot position moves the popup; live report updates render through the portal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot?.lat, spot?.lon]);

  // The card grows when height, place and monument text arrive. Ask the popup to check its
  // anchor again, so it flips to the side with room instead of leaving the view.
  useEffect(() => {
    if (!spot) return;
    spotPopupRef.current?.setOffset(17);
  }, [spot]);

  const updateSplit = (value: number) => {
    const next = Math.min(0.9, Math.max(0.1, value));
    setSplit(next);
    onSplitChange?.(next);
  };

  const handleSplitDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    splitDragRef.current = true;
  };

  const handleSplitMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!splitDragRef.current) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    updateSplit((event.clientX - rect.left) / rect.width);
  };

  const handleSplitUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    splitDragRef.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The pointer may already be released.
    }
  };

  const handleSplitKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      updateSplit(splitRef.current - 0.04);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      updateSplit(splitRef.current + 0.04);
    }
  };

  const splitPercent = `${(split * 100).toFixed(2)}%`;
  const clipPercent = `${((1 - split) * 100).toFixed(2)}%`;

  return (
    <>
    <div className={`map-view ${measureActive ? 'is-measuring' : ''} ${compare ? 'is-comparing' : ''}`}>
      <div
        ref={containerRef}
        className="map-view__canvas"
        role="application"
        aria-label={`Map of Bavaria with a pin at ${place.name}. Drag to move, scroll or pinch to zoom, and click the map to read the height and site data of a spot.`}
      />
      <div
        ref={compareContainerRef}
        className="map-view__canvas map-view__split"
        aria-hidden="true"
        style={{
          clipPath: `inset(0 ${clipPercent} 0 0)`,
          visibility: compare ? 'visible' : 'hidden',
        }}
      />
      {compare && (
        <>
          <span
            className="map-split-label map-split-label--left"
            style={{ left: splitPercent }}
            aria-hidden="true"
          >
            {STYLE_META[compare.left].label}
          </span>
          <span
            className="map-split-label map-split-label--right"
            style={{ left: splitPercent }}
            aria-hidden="true"
          >
            {STYLE_META[compare.right].label}
          </span>
          <div className="map-split" aria-hidden="false">
            <span className="map-split__line" style={{ left: splitPercent }} aria-hidden="true" />
            <div
              className="map-split__handle"
              role="slider"
              tabIndex={0}
              aria-label="Compare divider: move it left or right to change what each side shows"
              aria-valuemin={10}
              aria-valuemax={90}
              aria-valuenow={Math.round(split * 100)}
              style={{ left: splitPercent }}
              onPointerDown={handleSplitDown}
              onPointerMove={handleSplitMove}
              onPointerUp={handleSplitUp}
              onPointerCancel={handleSplitUp}
              onKeyDown={handleSplitKey}
            >
              <GripVertical size={16} aria-hidden="true" />
            </div>
          </div>
        </>
      )}
      {failed && (
        <div className="map-fail" role="alert">
          <CircleAlert size={24} aria-hidden="true" />
          <strong>The map could not start</strong>
          <span>Please try a newer browser, or switch to the 3D view.</span>
        </div>
      )}
    </div>
    {spot &&
      createPortal(
        <SpotCard report={spot} variant="pin" onClose={onSpotClose} />,
        spotHost,
      )}
    </>
  );
}
