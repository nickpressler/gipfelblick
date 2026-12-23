import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, Marker, NavigationControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { RotateCcw } from 'lucide-react';
import type { Place } from '../types';

const TILE_URLS = [1, 2, 3, 4].map(
  (n) => `https://wmtsod${n}.bayernwolke.de/wmts/by_webkarte_grau/smerc/{z}/{x}/{y}`,
);

const BAVARIA_BOUNDS: [[number, number], [number, number]] = [
  [8.85, 47.2],
  [13.9, 50.58],
];
const MAX_BOUNDS: [[number, number], [number, number]] = [
  [8.35, 46.9],
  [14.4, 50.9],
];

interface LocatorMapProps {
  place: Place;
  variant: 'mini' | 'mobile';
  onPick(lat: number, lon: number): void;
}

/**
 * Official Bavaria overview map (WMTS "Webkarte Grau").
 * Used to pick a spot anywhere in the state; the pin follows the selected place.
 */
export function LocatorMap({ place, variant, onPick }: LocatorMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container,
        center: [11.35, 48.85],
        zoom: 6.3,
        minZoom: 5.6,
        maxZoom: 13.5,
        maxBounds: MAX_BOUNDS,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        scrollZoom: false,
        renderWorldCopies: false,
        style: {
          version: 8,
          sources: {
            'bavaria-basemap': {
              type: 'raster',
              tiles: TILE_URLS,
              tileSize: 256,
              minzoom: 0,
              maxzoom: 18,
              attribution:
                'Datenquellen: Bayerische Vermessungsverwaltung, GeoBasis-DE / BKG 2021/2023 (Daten verändert)',
            },
          },
          layers: [
            {
              id: 'background',
              type: 'background',
              paint: { 'background-color': '#e9e4d9' },
            },
            {
              id: 'basemap',
              type: 'raster',
              source: 'bavaria-basemap',
              paint: { 'raster-fade-duration': 180 },
            },
          ],
        },
      });
    } catch (err) {
      console.error('Overview map failed to start', err);
      setFailed(true);
      return;
    }

    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: false, visualizePitch: false }), 'top-right');
    map.fitBounds(BAVARIA_BOUNDS, { padding: 22, duration: 0 });
    map.on('load', () => {
      map.resize();
      map.fitBounds(BAVARIA_BOUNDS, { padding: 22, duration: 0 });
    });
    map.on('click', (e) => {
      onPickRef.current(e.lngLat.lat, e.lngLat.lng);
    });

    const pinEl = document.createElement('div');
    pinEl.className = 'gb-map-pin';
    pinEl.setAttribute('aria-hidden', 'true');
    const pulse = document.createElement('span');
    pulse.className = 'gb-map-pin__pulse';
    const dot = document.createElement('span');
    dot.className = 'gb-map-pin__dot';
    pinEl.append(pulse, dot);

    const marker = new Marker({ element: pinEl, anchor: 'center' })
      .setLngLat([place.lon, place.lat])
      .addTo(map);
    markerRef.current = marker;

    const observer = new ResizeObserver(() => {
      map.resize();
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      markerRef.current = null;
      mapRef.current = null;
      map.remove();
    };
    // Mount once; place and callback updates are handled by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    markerRef.current?.setLngLat([place.lon, place.lat]);
  }, [place.lat, place.lon]);

  const resetBounds = () => {
    mapRef.current?.fitBounds(BAVARIA_BOUNDS, { padding: 22, duration: 550 });
  };

  return (
    <div className={`locator-map locator-map--${variant}`}>
      <div
        ref={containerRef}
        className="locator-map__canvas"
        role="application"
        aria-label={`Map of Bavaria with a pin at ${place.name}. Tap the map to choose a spot.`}
      />
      {failed ? (
        <div className="locator-map__fallback">
          The overview map is not available here. Use search to pick a place.
        </div>
      ) : (
        <>
          <button
            type="button"
            className="map-reset"
            onClick={resetBounds}
            aria-label="Show all of Bavaria on the map"
            title="Show all of Bavaria"
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>All Bavaria</span>
          </button>
          <div className="map-credit" title="Overview map: Webkarte Grau Bayern (WMTS)">
            © BVV · GeoBasis-DE / BKG
          </div>
        </>
      )}
    </div>
  );
}
