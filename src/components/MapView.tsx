import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, Marker, NavigationControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { CircleAlert } from 'lucide-react';
import type { AppMode, OverlayInfo, Place, SurfaceStyle } from '../types';
import { WMS_DOP20, WMS_HISTORIC, WMS_RELIEF, fetchHeightGridForBounds } from '../lib/api';
import { buildHeightOverlay } from '../lib/heightOverlay';
import { loadSummits, summitsInBounds, type Summit } from '../lib/summits';

export interface FlyRequest {
  /** Target centre in WGS84. Leave out to keep the current map centre. */
  lon?: number;
  lat?: number;
  zoom?: number;
  token: number;
}

export interface InitialMapView {
  fitBavaria: boolean;
  lon: number;
  lat: number;
  zoom: number;
}

interface MapViewProps {
  /** False while the 3D view is showing; the map keeps its state and pauses its work. */
  active: boolean;
  place: Place;
  style: SurfaceStyle;
  mode: AppMode;
  initialView: InitialMapView;
  flyRequest: FlyRequest | null;
  onPick(lat: number, lon: number): void;
  onSummitPick(summit: Summit): void;
  onOverlayInfo(info: OverlayInfo | null): void;
  onOverlayLoading(loading: boolean): void;
  onOverlayError(): void;
}

type LngLatBox = [[number, number], [number, number], [number, number], [number, number]];

interface CachedOverlay {
  url: string;
  coordinates: LngLatBox;
  info: OverlayInfo;
}

interface MapApi {
  syncLayers(): void;
  scheduleRefresh(delay?: number): void;
  refreshOverlay(): void;
  refreshSummits(): void;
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
const OVERLAY_N = 65;
const RELIC_OVERLAY_N = 97;
const MAX_OVERLAY_CACHE = 6;

function wmsTileUrl(base: string, layer: string): string {
  return (
    `${base}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=` +
    '&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=512&HEIGHT=512&FORMAT=image/jpeg&TRANSPARENT=FALSE'
  );
}

function buildStyle(): Record<string, unknown> {
  const raster = (opacity = 1) => ({
    'raster-fade-duration': 140,
    'raster-opacity': opacity,
    'raster-resampling': 'linear',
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
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#e7e1d4' } },
      { id: 'dop20', type: 'raster', source: 'dop20', layout: { visibility: 'none' }, paint: raster() },
      { id: 'relief', type: 'raster', source: 'relief', layout: { visibility: 'none' }, paint: raster() },
      { id: 'hist-pos', type: 'raster', source: 'hist-pos', layout: { visibility: 'none' }, paint: raster() },
      { id: 'hist-ur', type: 'raster', source: 'hist-ur', layout: { visibility: 'none' }, paint: raster() },
    ],
  };
}

/**
 * The main 2D map: official WMS imagery tiles you can pan and zoom freely across Bavaria,
 * plus the coloured height overlay in "heights" style and summit markers in hiking mode.
 */
export function MapView({
  active,
  place,
  style,
  mode,
  initialView,
  flyRequest,
  onPick,
  onSummitPick,
  onOverlayInfo,
  onOverlayLoading,
  onOverlayError,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pinRef = useRef<Marker | null>(null);
  const summitMarkersRef = useRef<Marker[]>([]);
  const summitSeqRef = useRef(0);
  const styleReadyRef = useRef(false);
  const overlayLayerRef = useRef(false);
  const overlaySeqRef = useRef(0);
  const overlayAbortRef = useRef<AbortController | null>(null);
  const overlayTimerRef = useRef<number | null>(null);
  const overlayCacheRef = useRef<Map<string, CachedOverlay>>(new Map());
  const apiRef = useRef<MapApi | null>(null);
  const [failed, setFailed] = useState(false);

  const propsRef = useRef({
    active,
    style,
    mode,
    onPick,
    onSummitPick,
    onOverlayInfo,
    onOverlayLoading,
    onOverlayError,
  });
  propsRef.current = { active, style, mode, onPick, onSummitPick, onOverlayInfo, onOverlayLoading, onOverlayError };

  const initialRef = useRef(initialView);
  const placeRef = useRef(place);
  placeRef.current = place;

  // Mount once: create the map, pin and marker/layer logic.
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
        fadeDuration: 140,
        style: buildStyle() as never,
      });
    } catch (err) {
      console.error('Map failed to start', err);
      setFailed(true);
      return;
    }
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: true, visualizePitch: false }), 'bottom-right');

    const setVis = (id: string, visible: boolean) => {
      if (!styleReadyRef.current) return;
      try {
        const want = visible ? 'visible' : 'none';
        if (map.getLayoutProperty(id, 'visibility') !== want) map.setLayoutProperty(id, 'visibility', want);
      } catch {
        // Layer may not exist yet while the style is still loading.
      }
    };

    const syncHist = () => {
      if (!styleReadyRef.current) return;
      const hist = propsRef.current.style === 'historic';
      const wantUr = hist && map.getZoom() >= HIST_SPLIT_ZOOM;
      setVis('hist-pos', hist && !wantUr);
      setVis('hist-ur', wantUr);
    };

    const syncLayers = () => {
      if (!styleReadyRef.current) return;
      const current = propsRef.current;
      const relic = current.mode === 'relic';
      setVis('dop20', current.style === 'aerial');
      setVis('relief', current.style === 'lidar' || current.style === 'heights');
      syncHist();
      if (overlayLayerRef.current) {
        setVis('height-overlay', current.style === 'heights');
        try {
          map.setPaintProperty('height-overlay', 'raster-opacity', relic ? 1 : 0.94);
        } catch {
          // The overlay layer might still be settling; the next refresh sets it again.
        }
      }
    };

    const applyOverlay = (entry: CachedOverlay, relic: boolean) => {
      if (!styleReadyRef.current) return;
      const current = propsRef.current;
      if (!overlayLayerRef.current) {
        map.addSource('height-overlay', { type: 'image', url: entry.url, coordinates: entry.coordinates });
        map.addLayer({
          id: 'height-overlay',
          type: 'raster',
          source: 'height-overlay',
          paint: {
            'raster-opacity': relic ? 1 : 0.94,
            'raster-fade-duration': 0,
            'raster-resampling': 'linear',
          },
        });
        overlayLayerRef.current = true;
      } else {
        const source = map.getSource('height-overlay') as unknown as
          | { updateImage(options: { url: string; coordinates: LngLatBox }): void }
          | undefined;
        source?.updateImage({ url: entry.url, coordinates: entry.coordinates });
      }
      setVis('height-overlay', current.style === 'heights');
      try {
        map.setPaintProperty('height-overlay', 'raster-opacity', relic ? 1 : 0.94);
      } catch {
        // Ignore; visibility is already correct.
      }
      current.onOverlayInfo(entry.info);
      current.onOverlayLoading(false);
    };

    const refreshOverlay = async () => {
      const current = propsRef.current;
      if (!current.active || current.style !== 'heights' || !styleReadyRef.current) return;
      const bounds = map.getBounds();
      const west = Math.max(DATA_WEST, bounds.getWest());
      const east = Math.min(DATA_EAST, bounds.getEast());
      const south = Math.max(DATA_SOUTH, bounds.getSouth());
      const north = Math.min(DATA_NORTH, bounds.getNorth());
      if (!(east - west > 0.0006 && north - south > 0.0006)) return;

      const relic = current.mode === 'relic';
      const key = `${relic ? 'r' : 'h'}|${west.toFixed(4)}|${south.toFixed(4)}|${east.toFixed(4)}|${north.toFixed(4)}`;
      const seq = ++overlaySeqRef.current;
      overlayAbortRef.current?.abort();

      const cached = overlayCacheRef.current.get(key);
      if (cached) {
        applyOverlay(cached, relic);
        return;
      }

      const controller = new AbortController();
      overlayAbortRef.current = controller;
      current.onOverlayLoading(true);
      try {
        const box = await fetchHeightGridForBounds(
          { west, south, east, north },
          relic ? RELIC_OVERLAY_N : OVERLAY_N,
          controller.signal,
        );
        if (controller.signal.aborted || seq !== overlaySeqRef.current) return;
        if (box.validCount === 0) {
          if (overlayLayerRef.current) setVis('height-overlay', false);
          current.onOverlayInfo(null);
          current.onOverlayLoading(false);
          return;
        }
        const built = buildHeightOverlay(box, relic);
        const info = built.info;
        const coordinates: LngLatBox = [
          [west, north],
          [east, north],
          [east, south],
          [west, south],
        ];
        const entry: CachedOverlay = {
          url: built.canvas.toDataURL('image/png'),
          coordinates,
          info,
        };
        const cache = overlayCacheRef.current;
        cache.set(key, entry);
        while (cache.size > MAX_OVERLAY_CACHE) {
          const firstKey = cache.keys().next().value as string | undefined;
          if (firstKey === undefined) break;
          cache.delete(firstKey);
        }
        applyOverlay(entry, relic);
      } catch {
        if (controller.signal.aborted || seq !== overlaySeqRef.current) return;
        current.onOverlayLoading(false);
        current.onOverlayError();
      }
    };

    const clearSummitMarkers = () => {
      for (const marker of summitMarkersRef.current) marker.remove();
      summitMarkersRef.current = [];
    };

    const refreshSummits = async () => {
      const seq = ++summitSeqRef.current;
      if (!styleReadyRef.current) return;
      if (propsRef.current.mode !== 'hiking') {
        clearSummitMarkers();
        return;
      }
      const list = await loadSummits();
      if (seq !== summitSeqRef.current || propsRef.current.mode !== 'hiking') return;
      clearSummitMarkers();
      if (list.length === 0) return;

      const bounds = map.getBounds();
      const zoom = map.getZoom();
      const limit = zoom < 9 ? 12 : zoom < 10.5 ? 18 : zoom < 12 ? 26 : zoom < 13.5 ? 36 : zoom < 15 ? 46 : 58;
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
      for (const summit of items) {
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
        const marker = new Marker({ element: el, anchor: 'bottom' }).setLngLat([summit.lon, summit.lat]).addTo(map);
        summitMarkersRef.current.push(marker);
      }
    };

    const scheduleRefresh = (delay = 160) => {
      if (overlayTimerRef.current) window.clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = window.setTimeout(() => {
        overlayTimerRef.current = null;
        if (!styleReadyRef.current) return;
        syncLayers();
        const current = propsRef.current;
        if (current.active && current.style === 'heights') void refreshOverlay();
        void refreshSummits();
      }, delay);
    };

    apiRef.current = { syncLayers, scheduleRefresh, refreshOverlay, refreshSummits };

    map.on('load', () => {
      styleReadyRef.current = true;
      if (initial.fitBavaria) {
        map.fitBounds(BAVARIA_BOUNDS, { padding: 28, duration: 0 });
      }
      syncLayers();
      scheduleRefresh(0);
    });
    map.on('click', (event) => {
      propsRef.current.onPick(event.lngLat.lat, event.lngLat.lng);
    });
    map.on('moveend', () => scheduleRefresh());
    map.on('zoom', () => syncHist());

    // Pin marker follows the selected place.
    const pinEl = document.createElement('div');
    pinEl.className = 'map-pin';
    pinEl.setAttribute('aria-hidden', 'true');
    const pulse = document.createElement('span');
    pulse.className = 'map-pin__pulse';
    const dot = document.createElement('span');
    dot.className = 'map-pin__dot';
    pinEl.append(pulse, dot);
    const marker = new Marker({ element: pinEl, anchor: 'center' })
      .setLngLat([placeRef.current.lon, placeRef.current.lat])
      .addTo(map);
    pinRef.current = marker;

    const observer = new ResizeObserver(() => {
      map.resize();
      scheduleRefresh(240);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      if (overlayTimerRef.current) window.clearTimeout(overlayTimerRef.current);
      overlayAbortRef.current?.abort();
      overlaySeqRef.current++;
      summitSeqRef.current++;
      clearSummitMarkers();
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

  // React to view, surface and mode changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (active) map.resize();
    apiRef.current?.syncLayers();
    if (active && style === 'heights') {
      apiRef.current?.refreshOverlay();
    } else if (style !== 'heights') {
      overlayAbortRef.current?.abort();
      overlaySeqRef.current++;
      onOverlayInfo(null);
      onOverlayLoading(false);
    }
    apiRef.current?.refreshSummits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, style, mode]);

  // Pan or zoom when a place is chosen from search, the sidebar or a summit marker.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyRequest) return;
    map.stop();
    if (flyRequest.lon != null && flyRequest.lat != null) {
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
  }, [place.lat, place.lon]);

  return (
    <div className="map-view">
      <div
        ref={containerRef}
        className="map-view__canvas"
        role="application"
        aria-label={`Map of Bavaria with a pin at ${place.name}. Drag to move, scroll or pinch to zoom, and click the map to read a height.`}
      />
      {failed && (
        <div className="map-fail" role="alert">
          <CircleAlert size={24} aria-hidden="true" />
          <strong>The map could not start</strong>
          <span>Please try a newer browser, or switch to the 3D view.</span>
        </div>
      )}
    </div>
  );
}
