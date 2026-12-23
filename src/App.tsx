import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Info, TriangleAlert, X } from 'lucide-react';
import type {
  AreaPreset,
  Category,
  ExagPreset,
  Place,
  ProbeInfo,
  SurfaceStyle,
  TerrainPayload,
  ToastData,
  ToastTone,
} from './types';
import { DEFAULT_PLACE_ID, PLACES, PLACES_BY_ID } from './data/places';
import { DataServiceError, OutsideBavariaError, loadTerrain } from './lib/api';
import { placeFetchKey } from './lib/format';
import { isInBavariaBBox } from './lib/geo';
import { reverseGeocode } from './lib/placeSearch';
import { FULL_DOCK_QUERY, MOBILE_QUERY, useInstallState } from './hooks/useInstallState';
import { useMediaQuery } from './hooks/useMediaQuery';
import { Sidebar } from './components/Sidebar';
import { Stage } from './components/Stage';
import { HelpModal } from './components/HelpModal';
import { DataModal } from './components/DataModal';
import { InstallModal } from './components/InstallModal';
import { LibraryModal } from './components/LibraryModal';
import { SettingsModal } from './components/SettingsModal';

const STYLE_VALUES: SurfaceStyle[] = ['aerial', 'lidar', 'historic', 'heights'];
const AREA_VALUES: AreaPreset[] = ['wide', 'balanced', 'close'];
const EXAG_VALUES: ExagPreset[] = ['natural', 'clear', 'bold'];

interface InitialState {
  place: Place;
  style: SurfaceStyle;
  area: AreaPreset;
  exag: ExagPreset;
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

  const placeId = params.get('p');
  if (placeId && PLACES_BY_ID[placeId]) {
    place = { ...PLACES_BY_ID[placeId], source: 'curated' };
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
        description: 'A spot you picked in Bavaria. Drag the land to look around.',
        source: 'map',
      };
    }
  }

  if (!place) {
    try {
      const lastId = window.localStorage.getItem('gb_last_place');
      if (lastId && PLACES_BY_ID[lastId]) place = { ...PLACES_BY_ID[lastId], source: 'curated' };
    } catch {
      // Ignore blocked storage.
    }
  }

  if (!place) place = { ...PLACES_BY_ID[DEFAULT_PLACE_ID], source: 'curated' };

  const style = readParamEnum(params, 'style', STYLE_VALUES) ?? readEnum('gb_style', STYLE_VALUES, 'aerial');
  const area = readParamEnum(params, 'area', AREA_VALUES) ?? readEnum('gb_area', AREA_VALUES, 'balanced');
  const exag = readParamEnum(params, 'relief', EXAG_VALUES) ?? readEnum('gb_exag', EXAG_VALUES, 'clear');

  return { place, style, area, exag };
}

function buildUrl(place: Place, style: SurfaceStyle, area: AreaPreset, exag: ExagPreset): string {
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
  return `${window.location.pathname}?${params.toString()}`;
}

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
  const prefersReducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [spin, setSpin] = useState(!prefersReducedMotion);
  const [probe, setProbe] = useState<ProbeInfo | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const [terrain, setTerrain] = useState<TerrainPayload | null>(null);
  const [terrainMatchedKey, setTerrainMatchedKey] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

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

  const currentKey = placeFetchKey(place, area);
  const fresh = terrain !== null && terrainMatchedKey === currentKey;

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

  // Load official terrain for the selected place and area.
  useEffect(() => {
    const seq = ++requestSeq.current;
    const controller = new AbortController();
    const requestedPlace = place;
    const requestedKey = placeFetchKey(requestedPlace, area);

    setStatus('loading');
    setErrorMessage(null);

    loadTerrain(requestedPlace, area, controller.signal)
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
              : 'That spot is outside Bavaria. Official heights cover Bavaria only.',
            'info',
          );
          const fallback = lastStablePlaceRef.current;
          setPlace((current) =>
            current.source === requestedPlace.source &&
            current.lat === requestedPlace.lat &&
            current.lon === requestedPlace.lon
              ? fallback
              : current,
          );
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
    // The effect reruns only when the geographic request changes, not when a pin gets its name.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.lat, place.lon, place.offsetE, place.offsetN, area, retryNonce, showToast]);

  // Clear any height reading when the view changes.
  useEffect(() => {
    setProbe(null);
  }, [currentKey]);

  // If an image service fails, keep the app useful with generated height colors.
  useEffect(() => {
    if (!terrain) return;
    if (style === 'aerial' && !terrain.textures.aerial) {
      setStyle('heights');
      showToast('The aerial photo is unavailable right now, so height colors are shown instead.');
    } else if (style === 'lidar' && !terrain.textures.lidar) {
      setStyle('heights');
      showToast('The LiDAR relief image is unavailable right now, so height colors are shown instead.');
    } else if (style === 'historic' && !terrain.textures.historic) {
      setStyle('heights');
      showToast('The historical map is unavailable right now, so height colors are shown instead.');
    }
  }, [terrain, style, showToast]);

  // Keep the address bar shareable and remember the view settings.
  useEffect(() => {
    const shareable = place.source === 'geolocation' ? lastStablePlaceRef.current : place;
    try {
      window.history.replaceState(null, '', buildUrl(shareable, style, area, exag));
    } catch {
      // History updates can fail in sandboxed frames; the app still works.
    }
    try {
      window.localStorage.setItem('gb_style', style);
      window.localStorage.setItem('gb_area', area);
      window.localStorage.setItem('gb_exag', exag);
      if (PLACES_BY_ID[shareable.id]) window.localStorage.setItem('gb_last_place', shareable.id);
    } catch {
      // Ignore blocked storage.
    }
  }, [place, style, area, exag]);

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

  const handleSelectPlace = useCallback((next: Place) => {
    setProbe(null);
    setPlace((current) => {
      if (
        current.id === next.id &&
        current.lat === next.lat &&
        current.lon === next.lon &&
        current.name === next.name &&
        current.source === next.source
      ) {
        return current;
      }
      const source = next.source ?? (PLACES_BY_ID[next.id] ? 'curated' : 'search');
      return { ...next, source };
    });
    setLibraryOpen(false);
  }, []);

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
      description: 'A spot you picked in Bavaria. Drag the land to look around.',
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
                description: `A spot you picked near ${info.placeName}. Drag the land to look around.`,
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
          description: 'Your device’s spot in Bavaria. Drag the land to look around.',
          source: 'geolocation',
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
              prev.source === 'geolocation' && prev.lat === lat && prev.lon === lon
                ? {
                    ...prev,
                    region: info.county || info.placeName,
                    description: `Your device’s spot near ${info.placeName}${
                      info.county && info.county !== info.placeName ? `, ${info.county}` : ''
                    }. Drag the land to look around.`,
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
  }, [locating, showToast]);

  const handleStyleChange = useCallback((next: SurfaceStyle) => {
    setStyle(next);
  }, []);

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
        placeId={place.id}
        placeName={place.name}
        placeLocalName={place.localName}
        placeCategory={place.category}
        placeRegion={place.region}
        placeDescription={place.description}
        placeKnownHeight={place.knownHeight}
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
