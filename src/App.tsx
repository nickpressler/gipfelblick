import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Info, TriangleAlert, X } from 'lucide-react';
import type {
  AppMode,
  AreaPreset,
  Category,
  ExagPreset,
  OverlayInfo,
  Place,
  ProbeInfo,
  SurfaceStyle,
  TerrainPayload,
  ToastData,
  ToastTone,
  ViewKind,
} from './types';
import { APP_MODES } from './types';
import { DEFAULT_PLACE_ID, PLACES, PLACES_BY_ID } from './data/places';
import {
  DataServiceError,
  OutsideBavariaError,
  ensureSurface,
  fetchPointHeight,
  loadTerrain,
} from './lib/api';
import { placeFetchKey } from './lib/format';
import { isInBavariaBBox } from './lib/geo';
import { reverseGeocode } from './lib/placeSearch';
import { summitToPlace, type Summit } from './lib/summits';
import { FULL_DOCK_QUERY, MOBILE_QUERY, useInstallState } from './hooks/useInstallState';
import { useMediaQuery } from './hooks/useMediaQuery';
import { Sidebar } from './components/Sidebar';
import { Stage, type PinHeightStatus } from './components/Stage';
import type { FlyRequest, InitialMapView } from './components/MapView';
import { HelpModal } from './components/HelpModal';
import { DataModal } from './components/DataModal';
import { InstallModal } from './components/InstallModal';
import { LibraryModal } from './components/LibraryModal';
import { SettingsModal } from './components/SettingsModal';

const STYLE_VALUES: SurfaceStyle[] = ['aerial', 'lidar', 'historic', 'heights'];
/** Zoom the Relic hunting mode flies to: close enough to see earthworks on the map. */
const RELIC_ZOOM = 16;
const AREA_VALUES: AreaPreset[] = ['wide', 'balanced', 'close'];
const EXAG_VALUES: ExagPreset[] = ['natural', 'clear', 'bold'];

interface InitialState {
  place: Place;
  style: SurfaceStyle;
  area: AreaPreset;
  exag: ExagPreset;
  mode: AppMode;
  view3d: boolean;
  initialView: InitialMapView;
}

function readEnum<T extends string>(storageKey: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = window.localStorage.getItem(storageKey);
    if (value && (allowed as readonly string[]).includes(value)) return value as T;
  } catch {
    // Storage can be blocked in private windows; defaults still work.
  }
  return fallback;
}

function readParamEnum<T extends string>(params: URLSearchParams, key: string, allowed: readonly T[]): T | null {
  const value = params.get(key);
  if (value && (allowed as readonly string[]).includes(value)) return value as T;
  return null;
}

function parseCategory(value: string | null): Category {
  if (value === 'mountain' || value === 'lake' || value === 'town' || value === 'nature' || value === 'pin') {
    return value;
  }
  return 'pin';
}

function getInitialState(): InitialState {
  const params = new URLSearchParams(window.location.search);
  let place: Place | null = null;
  let explicitPlace = false;

  const placeId = params.get('p');
  if (placeId && PLACES_BY_ID[placeId]) {
    place = { ...PLACES_BY_ID[placeId], source: 'curated' };
    explicitPlace = true;
  }

  const latParam = params.get('lat');
  const lonParam = params.get('lon');
  if (!place && latParam != null && lonParam != null) {
    const lat = Number(latParam);
    const lon = Number(lonParam);
    if (Number.isFinite(lat) && Number.isFinite(lon) && isInBavariaBBox(lat, lon)) {
      const name = (params.get('n') || 'Dropped pin').slice(0, 80);
      const region = (params.get('r') || 'Bavaria').slice(0, 80);
      place = {
        id: `pin-${lat.toFixed(5)}-${lon.toFixed(5)}`,
        name,
        lat,
        lon,
        category: parseCategory(params.get('c')),
        region,
        description: 'A spot you picked in Bavaria. Zoom in closer and change the surface to look around.',
        source: 'map',
      };
      explicitPlace = true;
    }
  }

  let fromStorage = false;
  if (!place) {
    try {
      const lastId = window.localStorage.getItem('gb_last_place');
      if (lastId && PLACES_BY_ID[lastId]) {
        place = { ...PLACES_BY_ID[lastId], source: 'curated' };
        fromStorage = true;
      }
    } catch {
      // Ignore blocked storage.
    }
  }

  if (!place) place = { ...PLACES_BY_ID[DEFAULT_PLACE_ID], source: 'curated' };

  const mode = readParamEnum(params, 'mode', APP_MODES) ?? readEnum('gb_mode', APP_MODES, 'explore');
  const view3d = params.get('view') === '3d';
  const style =
    readParamEnum(params, 'style', STYLE_VALUES) ??
    (mode === 'relic' ? 'heights' : readEnum('gb_style', STYLE_VALUES, 'aerial'));
  const area = readParamEnum(params, 'area', AREA_VALUES) ?? readEnum('gb_area', AREA_VALUES, 'balanced');
  const exag = readParamEnum(params, 'relief', EXAG_VALUES) ?? readEnum('gb_exag', EXAG_VALUES, 'clear');

  // The 2D map starts where the user left off: on the chosen place, or on all of Bavaria
  // for a first visit.
  let initialView: InitialMapView;
  const relicZoom = mode === 'relic';
  if (explicitPlace) {
    const zoom = relicZoom ? RELIC_ZOOM : latParam != null ? 14 : place.category === 'mountain' ? 13.2 : 13.5;
    initialView = { fitBavaria: false, lon: place.lon, lat: place.lat, zoom };
  } else if (fromStorage) {
    initialView = { fitBavaria: false, lon: place.lon, lat: place.lat, zoom: relicZoom ? RELIC_ZOOM : 11.6 };
  } else {
    initialView = { fitBavaria: true, lon: 11.35, lat: 48.85, zoom: 6.9 };
  }

  return { place, style, area, exag, mode, view3d, initialView };
}

function buildUrl(
  place: Place,
  style: SurfaceStyle,
  area: AreaPreset,
  exag: ExagPreset,
  mode: AppMode,
  view3d: boolean,
): string {
  const params = new URLSearchParams();
  if (PLACES_BY_ID[place.id]) {
    params.set('p', place.id);
  } else {
    params.set('lat', place.lat.toFixed(6));
    params.set('lon', place.lon.toFixed(6));
    params.set('n', (place.name || 'Dropped pin').slice(0, 80));
    params.set('c', place.category);
    params.set('r', (place.region || 'Bavaria').slice(0, 80));
  }
  params.set('style', style);
  params.set('area', area);
  params.set('relief', exag);
  if (mode !== 'explore') params.set('mode', mode);
  if (view3d) params.set('view', '3d');
  return `${window.location.pathname}?${params.toString()}`;
}

const SURFACE_LABEL: Record<Exclude<SurfaceStyle, 'heights'>, string> = {
  aerial: 'aerial photo',
  lidar: 'LiDAR relief image',
  historic: 'historical map',
};

export function App() {
  const initialRef = useRef<InitialState | null>(null);
  if (!initialRef.current) initialRef.current = getInitialState();
  const initial = initialRef.current;

  const isMobileUi = useMediaQuery(MOBILE_QUERY);
  const fullDock = useMediaQuery(FULL_DOCK_QUERY);
  const install = useInstallState();

  const [place, setPlace] = useState<Place>(initial.place);
  const [style, setStyle] = useState<SurfaceStyle>(initial.style);
  const [area, setArea] = useState<AreaPreset>(initial.area);
  const [exag, setExag] = useState<ExagPreset>(initial.exag);
  const [mode, setMode] = useState<AppMode>(initial.mode);
  const [view3d, setView3d] = useState(initial.view3d);
  const prefersReducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [spin, setSpin] = useState(!prefersReducedMotion);
  const [probe, setProbe] = useState<ProbeInfo | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [flyRequest, setFlyRequest] = useState<FlyRequest | null>(null);

  const [terrain, setTerrain] = useState<TerrainPayload | null>(null);
  const [terrainMatchedKey, setTerrainMatchedKey] = useState<string | null>(null);
  const [textureRev, setTextureRev] = useState(0);
  const [surfaceLoading, setSurfaceLoading] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(initial.view3d ? 'loading' : 'ready');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const [pinHeight, setPinHeight] = useState<number | null>(null);
  const [pinHeightStatus, setPinHeightStatus] = useState<PinHeightStatus>('loading');
  const [pinRetry, setPinRetry] = useState(0);
  const [overlayInfo, setOverlayInfo] = useState<OverlayInfo | null>(null);
  const [overlayLoading, setOverlayLoading] = useState(false);

  const [locating, setLocating] = useState(false);
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  const [helpOpen, setHelpOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [toast, setToast] = useState<ToastData | null>(null);
  const toastTimer = useRef<number | null>(null);
  const showToast = useCallback((message: string, tone: ToastTone = 'info') => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 5600);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const requestSeq = useRef(0);
  const lastStablePlaceRef = useRef<Place>(initial.place);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const flySeq = useRef(0);
  const styleRef = useRef(style);
  styleRef.current = style;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const overlayErrorAtRef = useRef(0);

  const currentKey = placeFetchKey(place, area);
  const fresh = terrain !== null && terrainMatchedKey === currentKey;

  const flyToPlace = useCallback((next: Place, zoomOverride?: number) => {
    const zoom =
      zoomOverride ??
      (modeRef.current === 'relic'
        ? RELIC_ZOOM
        : next.category === 'pin'
          ? 14
          : next.source === 'summit'
            ? 14.2
            : 13.2);
    flySeq.current += 1;
    setFlyRequest({ lon: next.lon, lat: next.lat, zoom, token: flySeq.current });
  }, []);

  // Online / offline status.
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Read the official height at the pin with a single small request (about a second).
  useEffect(() => {
    const controller = new AbortController();
    setPinHeightStatus('loading');
    setPinHeight(null);
    fetchPointHeight(place.lat, place.lon, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        if (value == null) {
          setPinHeight(null);
          setPinHeightStatus('none');
        } else {
          setPinHeight(value);
          setPinHeightStatus('ready');
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setPinHeight(null);
        setPinHeightStatus('error');
      });
    return () => controller.abort();
  }, [place.lat, place.lon, pinRetry]);

  // Load official 3D terrain only when the 3D view is on.
  useEffect(() => {
    if (!view3d) {
      requestSeq.current += 1;
      setSurfaceLoading(false);
      return;
    }
    const seq = ++requestSeq.current;
    const controller = new AbortController();
    const requestedPlace = place;
    const requestedKey = placeFetchKey(requestedPlace, area);

    setStatus('loading');
    setErrorMessage(null);

    loadTerrain(requestedPlace, area, styleRef.current, controller.signal)
      .then((payload) => {
        if (seq !== requestSeq.current || controller.signal.aborted) return;
        setTerrain(payload);
        setTerrainMatchedKey(requestedKey);
        setStatus('ready');
        if (requestedPlace.source !== 'geolocation') {
          lastStablePlaceRef.current = requestedPlace;
        }
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current || controller.signal.aborted) return;
        if (err instanceof OutsideBavariaError) {
          showToast(
            requestedPlace.source === 'geolocation'
              ? 'You appear to be outside Bavaria. Gipfelblick only uses official Bavarian data.'
              : 'That spot is outside Bavaria, so there is no official 3D terrain. Move the pin inside Bavaria.',
            'info',
          );
          setStatus('ready');
          setErrorMessage(null);
          setView3d(false);
          return;
        }
        setStatus('error');
        if (err instanceof DataServiceError) {
          setErrorMessage(err.message);
        } else if (!navigator.onLine) {
          setErrorMessage('You are offline. Reconnect to load official terrain.');
        } else {
          setErrorMessage('The official data service did not answer. Please try again in a moment.');
        }
      });

    return () => controller.abort();
    // The effect reruns only when 3D is switched on or the geographic request changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view3d, place.lat, place.lon, place.offsetE, place.offsetN, area, retryNonce, showToast]);

  // Fetch an image surface on demand when it is not in the loaded 3D terrain yet.
  useEffect(() => {
    if (!view3d || !fresh || !terrain) {
      setSurfaceLoading(false);
      return;
    }
    if (style === 'heights' || terrain.textures[style]) {
      setSurfaceLoading(false);
      return;
    }
    if (terrain.surfaceFailed?.[style]) {
      const label = SURFACE_LABEL[style];
      setStyle('heights');
      showToast(`The ${label} is unavailable right now, so height colors are shown instead.`, 'info');
      return;
    }
    const controller = new AbortController();
    setSurfaceLoading(true);
    ensureSurface(terrain, style, controller.signal)
      .then((ok) => {
        if (controller.signal.aborted) return;
        setSurfaceLoading(false);
        if (ok) {
          setTextureRev((value) => value + 1);
        } else {
          const label = SURFACE_LABEL[style];
          setStyle('heights');
          showToast(`The ${label} is unavailable right now, so height colors are shown instead.`, 'info');
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setSurfaceLoading(false);
        const label = SURFACE_LABEL[style];
        setStyle('heights');
        showToast(`The ${label} is unavailable right now, so height colors are shown instead.`, 'info');
      });
    return () => controller.abort();
  }, [view3d, fresh, terrain, style, textureRev, showToast]);

  // Clear any height reading when the view changes.
  useEffect(() => {
    setProbe(null);
  }, [currentKey]);

  // Keep the address bar shareable and remember the view settings.
  useEffect(() => {
    const shareable = place.source === 'geolocation' ? lastStablePlaceRef.current : place;
    try {
      window.history.replaceState(null, '', buildUrl(shareable, style, area, exag, mode, view3d));
    } catch {
      // History updates can fail in sandboxed frames; the app still works.
    }
    try {
      window.localStorage.setItem('gb_style', style);
      window.localStorage.setItem('gb_area', area);
      window.localStorage.setItem('gb_exag', exag);
      window.localStorage.setItem('gb_mode', mode);
      if (PLACES_BY_ID[shareable.id]) window.localStorage.setItem('gb_last_place', shareable.id);
    } catch {
      // Ignore blocked storage.
    }
  }, [place, style, area, exag, mode, view3d]);

  // Escape clears a height reading when it has focus outside the 3D view.
  useEffect(() => {
    if (!probe) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !helpOpen && !dataOpen && !installOpen && !libraryOpen && !settingsOpen) {
        setProbe(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [probe, helpOpen, dataOpen, installOpen, libraryOpen, settingsOpen]);

  const handleSelectPlace = useCallback(
    (next: Place) => {
      setProbe(null);
      const source = next.source ?? (PLACES_BY_ID[next.id] ? 'curated' : 'search');
      const resolved = { ...next, source };
      setPlace((current) => {
        if (
          current.id === resolved.id &&
          current.lat === resolved.lat &&
          current.lon === resolved.lon &&
          current.name === resolved.name &&
          current.source === resolved.source
        ) {
          return current;
        }
        return resolved;
      });
      setLibraryOpen(false);
      flyToPlace(resolved);
    },
    [flyToPlace],
  );

  const handleSummitPick = useCallback(
    (summit: Summit) => {
      const next = summitToPlace(summit);
      setProbe(null);
      setPlace(next);
      flyToPlace(next, modeRef.current === 'relic' ? RELIC_ZOOM : 14.4);
    },
    [flyToPlace],
  );

  const handleSurprise = useCallback(() => {
    const pool = PLACES.filter((p) => p.id !== place.id);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) handleSelectPlace(pick);
  }, [place.id, handleSelectPlace]);

  const handleMapPick = useCallback((lat: number, lon: number) => {
    const base: Place = {
      id: `pin-${lat.toFixed(5)}-${lon.toFixed(5)}`,
      name: 'Dropped pin',
      lat,
      lon,
      category: 'pin',
      region: 'Bavaria',
      description: 'A spot you picked in Bavaria. Zoom in closer and change the surface to look around.',
      source: 'map',
    };
    setProbe(null);
    setPlace(base);

    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;
    reverseGeocode(lat, lon, controller.signal)
      .then((info) => {
        if (!info || controller.signal.aborted) return;
        setPlace((prev) =>
          prev.source === 'map' && prev.lat === lat && prev.lon === lon
            ? {
                ...prev,
                name: `Near ${info.placeName}`,
                region: info.county || 'Bavaria',
                description: `A spot you picked near ${info.placeName}. Zoom in closer and change the surface to look around.`,
              }
            : prev,
        );
      })
      .catch(() => {
        // Keep the friendly "Dropped pin" name if reverse search is unavailable.
      });
  }, []);

  const handleNearMe = useCallback(() => {
    if (locating) return;
    if (!('geolocation' in navigator)) {
      showToast('This browser cannot share your location. Pick a place on the map instead.', 'info');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        if (!isInBavariaBBox(lat, lon)) {
          showToast('You appear to be outside Bavaria. Gipfelblick only uses official Bavarian data.', 'info');
          return;
        }
        const base: Place = {
          id: 'your-location',
          name: 'Your location',
          lat,
          lon,
          category: 'pin',
          region: 'Bavaria',
          description: 'Your device’s spot in Bavaria. Zoom in closer and change the surface to look around.',
          source: 'geolocation',
        };
        setProbe(null);
        setPlace(base);
        flyToPlace(base, modeRef.current === 'relic' ? RELIC_ZOOM : 13.5);

        reverseAbortRef.current?.abort();
        const controller = new AbortController();
        reverseAbortRef.current = controller;
        reverseGeocode(lat, lon, controller.signal)
          .then((info) => {
            if (!info || controller.signal.aborted) return;
            setPlace((prev) =>
              prev.source === 'geolocation' && prev.lat === lat && prev.lon === lon
                ? {
                    ...prev,
                    region: info.county || info.placeName,
                    description: `Your device’s spot near ${info.placeName}${
                      info.county && info.county !== info.placeName ? `, ${info.county}` : ''
                    }. Zoom in closer and change the surface to look around.`,
                  }
                : prev,
            );
          })
          .catch(() => {
            // Location still works without a nearby place name.
          });
      },
      (err) => {
        setLocating(false);
        showToast(
          err.code === 1
            ? 'Location access was blocked. You can still pick any place on the map.'
            : 'We could not find your location just now. Try again or pick a place on the map.',
          'info',
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }, [locating, showToast, flyToPlace]);

  const handleStyleChange = useCallback((next: SurfaceStyle) => {
    setStyle(next);
  }, []);

  const handleModeChange = useCallback(
    (next: AppMode) => {
      setMode(next);
      if (next === 'relic') {
        setStyle('heights');
        flySeq.current += 1;
        setFlyRequest({ zoom: RELIC_ZOOM, token: flySeq.current });
        showToast('Relic hunting on: zoom close to spot old roads, walls and buildings.', 'info');
      } else if (next === 'hiking') {
        if (styleRef.current === 'heights') setStyle('aerial');
        showToast('Hiking mode on: tap a summit marker to jump to it.', 'info');
      } else if (styleRef.current === 'heights') {
        setStyle('aerial');
      }
    },
    [showToast],
  );

  const handleViewChange = useCallback((next: ViewKind) => {
    if (next === '3d') {
      setView3d(true);
      return;
    }
    setView3d(false);
    setProbe(null);
    setErrorMessage(null);
    setStatus('ready');
  }, []);

  const handleOverlayInfo = useCallback((info: OverlayInfo | null) => {
    setOverlayInfo(info);
  }, []);

  const handleOverlayLoading = useCallback((loading: boolean) => {
    setOverlayLoading(loading);
  }, []);

  const handleOverlayError = useCallback(() => {
    setOverlayLoading(false);
    const now = Date.now();
    if (now - overlayErrorAtRef.current < 12000) return;
    overlayErrorAtRef.current = now;
    showToast('Height colours could not load for this view. LiDAR relief is still shown.', 'info');
  }, [showToast]);

  const handleAreaChange = useCallback((next: AreaPreset) => {
    setProbe(null);
    setArea(next);
  }, []);

  const handleExagChange = useCallback((next: ExagPreset) => {
    setProbe(null);
    setExag(next);
  }, []);

  const handleUserInteract = useCallback(() => {
    setSpin((current) => (current ? false : current));
  }, []);

  const handleToggleSpin = useCallback(() => {
    setSpin((current) => !current);
  }, []);

  const handleResetView = useCallback(() => {
    setSpin(false);
    setProbe(null);
    setResetSignal((value) => value + 1);
  }, []);

  const handleOutsidePick = useCallback(() => {
    showToast('That spot is outside Bavaria, so there is no official height. Try the colored land.', 'info');
  }, [showToast]);

  const handleRetry = useCallback(() => {
    setRetryNonce((value) => value + 1);
    setPinRetry((value) => value + 1);
  }, []);

  const openHelp = useCallback(() => setHelpOpen(true), []);
  const openData = useCallback(() => setDataOpen(true), []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);

  const handleInstallClick = useCallback(() => {
    if (install.standalone) {
      showToast('Gipfelblick is already installed on this device.', 'success');
      return;
    }
    if (install.canPrompt) {
      void install.promptInstall().then((outcome) => {
        if (outcome === 'accepted') {
          showToast('Gipfelblick was installed. Open it from your home screen or app list.', 'success');
        }
      });
      return;
    }
    setInstallOpen(true);
  }, [install, showToast]);

  const handlePromptInstall = useCallback(() => {
    void install.promptInstall().then((outcome) => {
      if (outcome === 'accepted') {
        setInstallOpen(false);
        showToast('Gipfelblick was installed. Open it from your home screen or app list.', 'success');
      }
    });
  }, [install, showToast]);

  return (
    <div className="app">
      <Sidebar
        isMobileUi={isMobileUi}
        place={place}
        locating={locating}
        onSelectPlace={handleSelectPlace}
        onOpenLibrary={() => setLibraryOpen(true)}
        onOpenData={openData}
        onNearMe={handleNearMe}
        onSurprise={handleSurprise}
        onMapPick={handleMapPick}
      />

      <Stage
        isMobileUi={isMobileUi}
        fullDock={fullDock}
        place={place}
        terrain={terrain}
        fresh={fresh}
        status={status}
        errorMessage={errorMessage}
        style={style}
        area={area}
        exag={exag}
        spin={spin}
        probe={probe}
        offline={!online}
        resetSignal={resetSignal}
        mode={mode}
        view3d={view3d}
        textureRev={textureRev}
        surfaceLoading={surfaceLoading}
        pinHeight={pinHeight}
        pinHeightStatus={pinHeightStatus}
        overlayInfo={overlayInfo}
        overlayLoading={overlayLoading}
        flyRequest={flyRequest}
        initialView={initial.initialView}
        onStyle={handleStyleChange}
        onArea={handleAreaChange}
        onExag={handleExagChange}
        onSpin={setSpin}
        onResetView={handleResetView}
        onProbe={setProbe}
        onOutsidePick={handleOutsidePick}
        onUserInteract={handleUserInteract}
        onToggleSpin={handleToggleSpin}
        onRequestClearProbe={() => setProbe(null)}
        onOpenSettings={openSettings}
        onOpenHelp={openHelp}
        onOpenData={openData}
        onInstall={handleInstallClick}
        onRetry={handleRetry}
        onMode={handleModeChange}
        onView={handleViewChange}
        onMapPick={handleMapPick}
        onSummitPick={handleSummitPick}
        onOverlayInfo={handleOverlayInfo}
        onOverlayLoading={handleOverlayLoading}
        onOverlayError={handleOverlayError}
      />

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <DataModal
        open={dataOpen}
        onClose={() => setDataOpen(false)}
        loadedAt={terrain ? new Date(terrain.heights.fetchedAt) : null}
      />
      <InstallModal
        open={installOpen}
        onClose={() => setInstallOpen(false)}
        install={install}
        onInstall={handlePromptInstall}
      />
      <LibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        place={place}
        onSelect={handleSelectPlace}
      />
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        style={style}
        area={area}
        exag={exag}
        spin={spin}
        is3d={view3d}
        mode={mode}
        onStyle={handleStyleChange}
        onArea={handleAreaChange}
        onExag={handleExagChange}
        onSpin={setSpin}
        onReset={handleResetView}
      />

      {toast && (
        <div key={toast.id} className={`toast toast--${toast.tone}`} role="status" aria-live="polite">
          <span className="toast__icon" aria-hidden="true">
            {toast.tone === 'success' ? (
              <Check size={16} />
            ) : toast.tone === 'error' ? (
              <TriangleAlert size={16} />
            ) : (
              <Info size={16} />
            )}
          </span>
          <span className="toast__text">{toast.message}</span>
          <button type="button" className="toast__close" onClick={() => setToast(null)} aria-label="Dismiss message">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
