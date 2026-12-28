import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Info, TriangleAlert, X } from 'lucide-react';
import type {
  AreaPreset,
  Category,
  CompareState,
  ExagPreset,
  OverlayInfo,
  Place,
  ProbeInfo,
  SurfaceStyle,
  TerrainPayload,
  TerrainSurface,
  ToastData,
  ToastTone,
  ViewKind,
} from './types';
import { AREA_LABEL, STYLE_META } from './types';
import { DEFAULT_PLACE_ID, PLACES_BY_ID } from './data/places';
import {
  DataServiceError,
  OutsideBavariaError,
  downloadArea,
  ensureSurface,
  fetchHeightsAt,
  fetchMonumentOverlay,
  fetchPointHeight,
  loadTerrain,
} from './lib/api';
import { listAreaKeys } from './lib/areaCache';
import type { City } from './data/cities';
import { placeFetchKey } from './lib/format';
import {
  MAX_MEASURE_POINTS,
  formatArea,
  formatDistance,
  measureMapView,
  parseMeasureParam,
  pathLengthMeters,
  polygonAreaSquareMeters,
  sampleAlongPath,
  type MeasureGeometry,
  type MeasureMode,
  type MeasurePoint,
  type MeasureProfile,
} from './lib/measure';
import {
  MAX_PROJECTS,
  addProjectItem,
  createProject,
  loadProjects,
  newId,
  rememberProject,
  removeProject,
  removeProjectItem,
  renameProject,
  saveProjects,
  type MapViewport,
  type Project,
  type ProjectItem,
  type ProjectTarget,
  type SavedViewState,
  type TrimKind,
} from './lib/projects';
import { buildShareUrl, copyText, parseCompareParam } from './lib/share';
import { isInBavariaBBox } from './lib/geo';
import { reverseGeocode } from './lib/placeSearch';
import { summitToPlace, type Summit } from './lib/summits';
import { FULL_DOCK_QUERY, MOBILE_QUERY, useInstallState } from './hooks/useInstallState';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useSpotReport, type SpotTarget } from './hooks/useSpotReport';
import { Sidebar } from './components/Sidebar';
import { Stage, type PinHeightStatus } from './components/Stage';
import type { FlyRequest, InitialMapView } from './components/MapView';
import { HelpModal } from './components/HelpModal';
import { DataModal } from './components/DataModal';
import { InstallModal } from './components/InstallModal';
import { LibraryModal } from './components/LibraryModal';
import { ProjectsModal } from './components/ProjectsModal';
import { SaveArtifactModal, type SaveArtifactKind } from './components/SaveMeasurementModal';
import { SettingsModal } from './components/SettingsModal';

const STYLE_VALUES: SurfaceStyle[] = ['aerial', 'lidar', 'historic'];
/** Number of official heights sampled along a measure line for the climb and profile. */
const PROFILE_SAMPLES = 32;
const AREA_VALUES: AreaPreset[] = ['wide', 'balanced', 'close'];
const EXAG_VALUES: ExagPreset[] = ['natural', 'clear', 'bold'];

interface InitialState {
  place: Place;
  style: SurfaceStyle;
  colors: boolean;
  monuments: boolean;
  crosshair: boolean;
  area: AreaPreset;
  exag: ExagPreset;
  view3d: boolean;
  compare: CompareState | null;
  initialView: InitialMapView;
  /** Measurement from a shared or saved link, shown in the measure tool on load. */
  measure: MeasureGeometry | null;
  measureName: string | null;
}

/** Read the saved 2D map centre and zoom from a link (vc=lat,lon and zoom=…). */
function parseViewportParam(vc: string | null, zoomRaw: string | null): MapViewport | null {
  if (!vc || !zoomRaw) return null;
  const parts = vc.split(',');
  if (parts.length !== 2) return null;
  const lat = Number(parts[0]);
  const lon = Number(parts[1]);
  const zoom = Number(zoomRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(zoom)) return null;
  if (lat < 46.7 || lat > 51.0 || lon < 8.15 || lon > 14.65) return null;
  if (zoom < 5.5 || zoom > 19) return null;
  return { lat, lon, zoom };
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

function readRaw(storageKey: string): string | null {
  try {
    return window.localStorage.getItem(storageKey);
  } catch {
    return null;
  }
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

  // There is one mode now. Links and settings from the old three-mode version still open
  // the LiDAR look with height colours when they named the old Relic hunting mode.
  const legacyMode = params.get('mode') ?? readRaw('gb_mode');
  const relicLink = params.get('mode') === 'relic';
  const relicDefault = relicLink || (params.get('mode') == null && legacyMode === 'relic');
  const compare = parseCompareParam(params.get('cmp'));
  // A measurement link reopens the 2D map with the measure tool filled in.
  const measure = parseMeasureParam(params.get('ml'));
  const nameParam = params.get('mn');
  const cleanName = nameParam ? nameParam.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  const measureName = measure && cleanName ? cleanName : null;
  const view3d = params.get('view') === '3d' && !measure && !compare;
  // The base surface and the height colour layer are separate. Links and saved settings from
  // older versions used style=heights for the colour look: read that as LiDAR relief + colours.
  const styleParam = params.get('style');
  const rawStyle = styleParam ?? readRaw('gb_style');
  let style: SurfaceStyle;
  if (rawStyle === 'heights') style = 'lidar';
  else if (styleParam == null && relicDefault) style = 'lidar';
  else if (rawStyle && (STYLE_VALUES as readonly string[]).includes(rawStyle)) style = rawStyle as SurfaceStyle;
  else style = 'aerial';

  const colorParam = params.get('colors');
  const storedColors = readRaw('gb_colors');
  let colors: boolean;
  if (colorParam === '1') colors = true;
  else if (colorParam === '0') colors = false;
  else if (rawStyle === 'heights') colors = true;
  else if (relicLink) colors = true;
  else if (storedColors === '1') colors = true;
  else if (storedColors === '0') colors = false;
  else colors = false;

  const monParam = params.get('mon');
  const storedMonuments = readRaw('gb_monuments');
  let monuments: boolean;
  if (monParam === '1') monuments = true;
  else if (monParam === '0') monuments = false;
  else monuments = storedMonuments === '1';

  const crossParam = params.get('cross');
  const storedCrosshair = readRaw('gb_crosshair');
  const crosshair = crossParam === '1' || (crossParam !== '0' && storedCrosshair === '1');

  const area = readParamEnum(params, 'area', AREA_VALUES) ?? readEnum('gb_area', AREA_VALUES, 'balanced');
  const exag = readParamEnum(params, 'relief', EXAG_VALUES) ?? readEnum('gb_exag', EXAG_VALUES, 'clear');

  // The 2D map starts where the user left off: on the chosen place, or on all of Bavaria
  // for a first visit.
  let initialView: InitialMapView;
  const measureView = measure ? measureMapView(measure.points) : null;
  const viewport = parseViewportParam(params.get('vc'), params.get('zoom'));
  if (measureView) {
    // Show the whole measurement, with room for the measure panel at the bottom.
    initialView = {
      fitBavaria: false,
      lon: measureView.lon,
      lat: measureView.lat,
      zoom: measureView.zoom,
      ...(measureView.bounds ? { bounds: measureView.bounds } : {}),
    };
  } else if (viewport) {
    // A saved view link reopens the same part of the map at the same zoom.
    initialView = { fitBavaria: false, lon: viewport.lon, lat: viewport.lat, zoom: viewport.zoom };
  } else if (explicitPlace) {
    const zoom = latParam != null ? 14 : place.category === 'mountain' ? 13.2 : 13.5;
    initialView = { fitBavaria: false, lon: place.lon, lat: place.lat, zoom };
  } else if (fromStorage) {
    initialView = { fitBavaria: false, lon: place.lon, lat: place.lat, zoom: 11.6 };
  } else {
    initialView = { fitBavaria: true, lon: 11.35, lat: 48.85, zoom: 6.9 };
  }

  return { place, style, colors, monuments, crosshair, area, exag, view3d, compare, initialView, measure, measureName };
}

/** A friendly default name for a measurement that is about to be saved. */
function defaultMeasureName(measure: MeasureGeometry, placeName: string): string {
  if (measure.mode === 'distance') {
    if (measure.points.length < 2) return `Spot near ${placeName}`;
    return `${placeName} line · ${formatDistance(pathLengthMeters(measure.points))}`;
  }
  if (measure.points.length >= 3) return `${placeName} area · ${formatArea(polygonAreaSquareMeters(measure.points))}`;
  return `Outline near ${placeName} · ${formatDistance(pathLengthMeters(measure.points))}`;
}

const SURFACE_LABEL: Record<SurfaceStyle, string> = {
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
  const [colors, setColors] = useState(initial.colors);
  const [monuments, setMonuments] = useState(initial.monuments);
  const [area, setArea] = useState<AreaPreset>(initial.area);
  const [exag, setExag] = useState<ExagPreset>(initial.exag);
  const [view3d, setView3d] = useState(initial.view3d);
  const [compare, setCompare] = useState<CompareState | null>(initial.compare);
  const prefersReducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [spin, setSpin] = useState(!prefersReducedMotion);
  const [probe, setProbe] = useState<ProbeInfo | null>(null);
  const [crosshair, setCrosshair] = useState(initial.crosshair);
  const [spotPin, setSpotPin] = useState<{
    lat: number;
    lon: number;
    zoom: number;
    token: number;
    /** Name of the search result or landmark that owns this temporary pin. */
    name?: string | null;
    /** Short kind label for a named pin ("Summit", "Town" and so on). */
    detail?: string | null;
  } | null>(null);
  const spotPinRef = useRef(spotPin);
  spotPinRef.current = spotPin;
  const [center3dRaw, setCenter3dRaw] = useState<{ lat: number; lon: number; height: number } | null>(null);
  const spotSeq = useRef(0);
  const [resetSignal, setResetSignal] = useState(0);
  const [flyRequest, setFlyRequest] = useState<FlyRequest | null>(null);

  const [terrain, setTerrain] = useState<TerrainPayload | null>(null);
  const [terrainMatchedKey, setTerrainMatchedKey] = useState<string | null>(null);
  const [monumentOverlay, setMonumentOverlay] = useState<{
    key: string;
    canvas: HTMLCanvasElement | null;
  } | null>(null);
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

  const [measureOpen, setMeasureOpen] = useState(initial.measure !== null);
  const [measureMode, setMeasureMode] = useState<MeasureMode>(initial.measure?.mode ?? 'distance');
  const [measurePoints, setMeasurePoints] = useState<MeasurePoint[]>(initial.measure?.points ?? []);
  const [measureName, setMeasureName] = useState<string | null>(initial.measureName);
  const [measureProfile, setMeasureProfile] = useState<MeasureProfile | null>(null);
  const [measureProfileLoading, setMeasureProfileLoading] = useState(false);

  const [projects, setProjects] = useState<Project[]>(() => loadProjects());
  const [saveKind, setSaveKind] = useState<SaveArtifactKind | null>(null);
  const [mapViewport, setMapViewport] = useState<MapViewport | null>(null);
  const mapViewportRef = useRef<MapViewport | null>(null);
  const [downloadedKeys, setDownloadedKeys] = useState<Set<string>>(() => new Set());
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const [locating, setLocating] = useState(false);
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  const [helpOpen, setHelpOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);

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

  const view3dRef = useRef(view3d);
  view3dRef.current = view3d;
  const requestSeq = useRef(0);
  const lastStablePlaceRef = useRef<Place>(initial.place);
  // Help says the device location is never saved. Saving and sharing use the last real place instead.
  const shareablePlace = useCallback(
    (source: Place): Place => (source.source === 'geolocation' ? lastStablePlaceRef.current : source),
    [],
  );
  const reverseAbortRef = useRef<AbortController | null>(null);
  const flySeq = useRef(0);
  const styleRef = useRef(style);
  styleRef.current = style;
  const placeRef = useRef(place);
  placeRef.current = place;
  const effective: TerrainSurface = colors ? 'heights' : style;
  const effectiveRef = useRef<TerrainSurface>(effective);
  effectiveRef.current = effective;
  const overlayErrorAtRef = useRef(0);

  const currentKey = placeFetchKey(place, area);
  const fresh = terrain !== null && terrainMatchedKey === currentKey;

  const flyToPlace = useCallback((next: Place, zoomOverride?: number) => {
    const zoom =
      zoomOverride ??
      (next.category === 'pin' ? 14 : next.source === 'summit' ? 14.2 : 13.2);
    flySeq.current += 1;
    setFlyRequest({ lon: next.lon, lat: next.lat, zoom, token: flySeq.current });
  }, []);

  // Which map sections are downloaded in this browser, so the view settings can say so.
  useEffect(() => {
    let alive = true;
    listAreaKeys()
      .then((keys) => {
        if (alive) setDownloadedKeys(new Set(keys));
      })
      .catch(() => {
        // IndexedDB may be blocked; downloads then simply stay unavailable.
      });
    return () => {
      alive = false;
    };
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

    const markReady = () => {
      setTerrainMatchedKey(requestedKey);
      setStatus('ready');
      if (requestedPlace.source !== 'geolocation') {
        lastStablePlaceRef.current = requestedPlace;
      }
    };
    loadTerrain(requestedPlace, area, effectiveRef.current, controller.signal, (payload, stage) => {
      if (seq !== requestSeq.current || controller.signal.aborted) return;
      if (stage === 'texture') {
        // A sharp tile was painted: upload the updated surface image.
        setTextureRev((value) => value + 1);
        return;
      }
      if (stage === 'first') {
        // Show the quick coarse land at once; finer heights and sharp tiles follow.
        setTerrain(payload);
        markReady();
        return;
      }
      // Finer heights arrived: rebuild the land in place without moving the camera.
      setTerrain((prev) =>
        prev && prev.cacheKey === payload.cacheKey && prev.heights === payload.heights && prev.textures === payload.textures
          ? prev
          : { ...payload, quiet: true },
      );
      markReady();
    })
      .then((payload) => {
        if (seq !== requestSeq.current || controller.signal.aborted) return;
        setTerrain((prev) =>
          prev === payload ||
          (prev && prev.cacheKey === payload.cacheKey && prev.heights === payload.heights && prev.textures === payload.textures)
            ? prev
            : payload,
        );
        markReady();
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current || controller.signal.aborted) return;
        if (err instanceof OutsideBavariaError) {
          showToast(
            requestedPlace.source === 'geolocation'
              ? 'You appear to be outside Bavaria. Gipfelblick only uses official Bavarian data.'
              : 'That spot is outside Bavaria, so there is no official 3D terrain. Move the view inside Bavaria.',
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

  // Load the official monument overlay for the 3D land when the layer is on. The height grid
  // refines in place with the same area, so only a new area or a toggle starts a new request.
  useEffect(() => {
    if (!monuments || !view3d || !terrain || terrainMatchedKey !== currentKey) {
      if (!monuments) setMonumentOverlay(null);
      return;
    }
    const key = terrain.cacheKey ?? currentKey;
    const controller = new AbortController();
    fetchMonumentOverlay(terrain.heights.bounds, controller.signal)
      .then((canvas) => {
        if (controller.signal.aborted) return;
        setMonumentOverlay(canvas ? { key, canvas } : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMonumentOverlay(null);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monuments, view3d, currentKey, terrainMatchedKey, retryNonce]);

  // Fetch the surface (or the height colours) on demand when the loaded 3D terrain lacks it.
  useEffect(() => {
    if (!view3d || !fresh || !terrain) {
      setSurfaceLoading(false);
      return;
    }
    if (terrain.textures[effective]) {
      setSurfaceLoading(false);
      return;
    }
    if (effective !== 'heights' && terrain.surfaceFailed?.[effective]) {
      setColors(true);
      showToast(`The ${SURFACE_LABEL[effective]} is unavailable right now, so height colours are shown instead.`, 'info');
      return;
    }
    const controller = new AbortController();
    setSurfaceLoading(true);
    const fail = () => {
      setSurfaceLoading(false);
      if (effective === 'heights') return;
      setColors(true);
      showToast(`The ${SURFACE_LABEL[effective]} is unavailable right now, so height colours are shown instead.`, 'info');
    };
    ensureSurface(terrain, effective, controller.signal, () => {
      if (controller.signal.aborted) return;
      setSurfaceLoading(false);
      setTextureRev((value) => value + 1);
    })
      .then((ok) => {
        if (controller.signal.aborted) return;
        if (ok) {
          setSurfaceLoading(false);
          setTextureRev((value) => value + 1);
        } else {
          fail();
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        fail();
      });
    return () => controller.abort();
    // textureRev is not a dependency: sharp tiles bump it while this load runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view3d, fresh, terrain, effective, showToast]);

  // Clear any height reading when the view changes.
  useEffect(() => {
    setProbe(null);
  }, [currentKey]);

  // The centre target needs a steady view, so stop the automatic spin while it is on.
  useEffect(() => {
    if (view3d && crosshair && spin) setSpin(false);
  }, [view3d, crosshair, spin]);

  useEffect(() => {
    if (!view3d || !crosshair) setCenter3dRaw(null);
  }, [view3d, crosshair]);

  // Keep the address bar shareable and remember the view settings. The open measurement and
  // the 2D map centre and zoom are part of the address, so reloading or copying the address
  // bar brings the same view back.
  useEffect(() => {
    const shareable = shareablePlace(place);
    // Do not put a map view around the device location into the address.
    const hideViewport = view3d || place.source === 'geolocation';
    const measure = measureOpen && measurePoints.length > 0 ? { mode: measureMode, points: measurePoints } : null;
    try {
      window.history.replaceState(
        null,
        '',
        buildShareUrl(
          { place: shareable, style, colors, monuments, area, exag, view3d },
          { measure, measureName, viewport: hideViewport ? null : mapViewport, compare },
        ),
      );
    } catch {
      // History updates can fail in sandboxed frames; the app still works.
    }
    try {
      window.localStorage.setItem('gb_style', style);
      window.localStorage.setItem('gb_colors', colors ? '1' : '0');
      window.localStorage.setItem('gb_monuments', monuments ? '1' : '0');
      window.localStorage.setItem('gb_crosshair', crosshair ? '1' : '0');
      window.localStorage.setItem('gb_area', area);
      window.localStorage.setItem('gb_exag', exag);
      if (PLACES_BY_ID[shareable.id]) window.localStorage.setItem('gb_last_place', shareable.id);
    } catch {
      // Ignore blocked storage.
    }
  }, [place, style, colors, monuments, crosshair, area, exag, view3d, compare, measureOpen, measureMode, measurePoints, measureName, mapViewport, shareablePlace]);

  // Escape closes a spot card or a height reading when focus is outside the 3D view.
  useEffect(() => {
    if (!probe && !spotPin) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !helpOpen &&
        !dataOpen &&
        !installOpen &&
        !libraryOpen &&
        !settingsOpen &&
        !projectsOpen &&
        saveKind === null
      ) {
        setProbe(null);
        setSpotPin(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [probe, spotPin, helpOpen, dataOpen, installOpen, libraryOpen, settingsOpen, projectsOpen, saveKind]);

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
      // A search result or library place becomes a named temporary pin with its spot card.
      spotSeq.current += 1;
      setSpotPin({
        lat: resolved.lat,
        lon: resolved.lon,
        zoom: resolved.source === 'summit' ? 14.2 : 13.5,
        token: spotSeq.current,
        name: resolved.name,
        detail:
          resolved.source === 'summit'
            ? 'Summit'
            : resolved.category === 'town'
              ? 'Town'
              : null,
      });
    },
    [flyToPlace],
  );

  const handleSummitPick = useCallback(
    (summit: Summit) => {
      const next = summitToPlace(summit);
      setProbe(null);
      setPlace(next);
      flyToPlace(next, 14.4);
      spotSeq.current += 1;
      setSpotPin({
        lat: next.lat,
        lon: next.lon,
        zoom: 14.4,
        token: spotSeq.current,
        name: next.name,
        detail: 'Summit',
      });
    },
    [flyToPlace],
  );

  const handleCityPick = useCallback(
    (city: City) => {
      const next: Place = {
        id: `city-${city.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name: city.name,
        lat: city.lat,
        lon: city.lon,
        category: 'town',
        region: 'Bavaria',
        description: `${city.name} in Bavaria. Zoom in closer, compare two map types or switch on 3D to look around.`,
        source: 'map',
      };
      setProbe(null);
      setPlace(next);
      const zoom = city.tier <= 2 ? 11.8 : city.tier === 3 ? 12.4 : 12.8;
      flyToPlace(next, zoom);
      spotSeq.current += 1;
      setSpotPin({
        lat: next.lat,
        lon: next.lon,
        zoom,
        token: spotSeq.current,
        name: next.name,
        detail: 'Town',
      });
    },
    [flyToPlace],
  );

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
    flyToPlace(base, 13.5);
    // A locator-map tap drops a temporary pin; its name follows the nearest place.
    spotSeq.current += 1;
    const token = spotSeq.current;
    setSpotPin({ lat, lon, zoom: 13.5, token, name: 'Dropped pin', detail: null });

    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;
    reverseGeocode(lat, lon, controller.signal)
      .then((info) => {
        if (!info || controller.signal.aborted) return;
        const name = `Near ${info.placeName}`;
        setPlace((prev) =>
          prev.source === 'map' && prev.lat === lat && prev.lon === lon
            ? {
                ...prev,
                name,
                region: info.county || 'Bavaria',
                description: `A spot you picked near ${info.placeName}. Zoom in closer and change the surface to look around.`,
              }
            : prev,
        );
        setSpotPin((prev) => (prev && prev.token === token ? { ...prev, name } : prev));
      })
      .catch(() => {
        // Keep the friendly "Dropped pin" name if reverse search is unavailable.
      });
  }, [flyToPlace]);

  /** A map click, long-press or right-click drops a temporary pin and opens its info card. */
  const handleSpotClick = useCallback((lat: number, lon: number, zoom: number) => {
    spotSeq.current += 1;
    setSpotPin({ lat, lon, zoom, token: spotSeq.current, name: null, detail: null });
  }, []);

  const handleSpotClose = useCallback(() => {
    setSpotPin(null);
  }, []);

  /**
   * The 3D probe moved. A named temporary pin (search result, summit, town) stays while the
   * probe is on the same spot; a click or hold on other ground replaces it with a plain pin.
   */
  const handleProbe = useCallback((next: ProbeInfo | null) => {
    setProbe(next);
    const pin = spotPinRef.current;
    if (!pin) return;
    if (!next || Math.abs(next.lat - pin.lat) > 5e-4 || Math.abs(next.lon - pin.lon) > 5e-4) {
      setSpotPin(null);
    }
  }, []);

  const handleCrosshairChange = useCallback((next: boolean) => {
    setCrosshair(next);
    if (!next && view3dRef.current) setCenter3dRaw(null);
  }, []);

  const handleCenterSpot = useCallback(
    (info: { lat: number; lon: number; height: number } | null) => {
      setCenter3dRaw(info);
    },
    [],
  );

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
        flyToPlace(base, 13.5);
        spotSeq.current += 1;
        setSpotPin({
          lat,
          lon,
          zoom: 13.5,
          token: spotSeq.current,
          name: 'Your location',
          detail: null,
        });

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

  const handleColorsChange = useCallback((next: boolean) => {
    setColors(next);
  }, []);

  const handleMonumentsChange = useCallback((next: boolean) => {
    setMonuments(next);
  }, []);

  const closeMeasure = useCallback(() => {
    setMeasureOpen(false);
    setMeasurePoints([]);
    setMeasureName(null);
    setMeasureProfile(null);
    setMeasureProfileLoading(false);
    setSaveKind(null);
  }, []);

  const handleMeasureToggle = useCallback(() => {
    setProbe(null);
    setSpotPin(null);
    if (measureOpen) {
      setMeasureOpen(false);
      setMeasurePoints([]);
      setMeasureName(null);
      setMeasureProfile(null);
      setMeasureProfileLoading(false);
      return;
    }
    // Measuring and comparing both own the map, so only one is on at a time.
    setCompare(null);
    setMeasureOpen(true);
  }, [measureOpen]);

  const handleMeasurePoint = useCallback((lat: number, lon: number) => {
    setMeasurePoints((prev) => (prev.length >= MAX_MEASURE_POINTS ? prev : [...prev, { lat, lon }]));
  }, []);

  const handleMeasureMove = useCallback((index: number, lat: number, lon: number) => {
    setMeasurePoints((prev) => {
      if (index < 0 || index >= prev.length) return prev;
      const point = prev[index];
      if (point.lat === lat && point.lon === lon) return prev;
      const next = prev.slice();
      next[index] = { lat, lon };
      return next;
    });
  }, []);

  const handleMeasureMode = useCallback((mode: MeasureMode) => {
    setMeasureMode(mode);
  }, []);

  const handleMeasureUndo = useCallback(() => {
    if (measurePoints.length <= 1) setMeasureName(null);
    setMeasurePoints((prev) => prev.slice(0, -1));
  }, [measurePoints.length]);

  const handleMeasureClear = useCallback(() => {
    setMeasurePoints([]);
    setMeasureName(null);
    setMeasureProfile(null);
  }, []);

  const handleViewChange = useCallback(
    (next: ViewKind) => {
      setCenter3dRaw(null);
      if (next === '3d') {
        closeMeasure();
        if (compare) {
          setCompare(null);
          showToast('Compare works on the 2D map. It is off in 3D.', 'info');
        }
        // Build the 3D land around the point in the middle of the 2D map.
        const viewport = mapViewportRef.current;
        const cur = placeRef.current;
        if (viewport) {
          const dLat = (viewport.lat - cur.lat) * 111320;
          const dLon = (viewport.lon - cur.lon) * 111320 * Math.cos((cur.lat * Math.PI) / 180);
          if (Math.hypot(dLat, dLon) > 60) {
            const lat = viewport.lat;
            const lon = viewport.lon;
            setProbe(null);
            setSpotPin(null);
            setPlace({
              id: `pin-${lat.toFixed(5)}-${lon.toFixed(5)}`,
              name: 'Dropped pin',
              lat,
              lon,
              category: 'pin',
              region: 'Bavaria',
              description: 'The middle of the 2D map. The 3D land is built around this spot.',
              source: 'map',
            });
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
                        description: `The middle of the 2D map, near ${info.placeName}. The 3D land is built around this spot.`,
                      }
                    : prev,
                );
              })
              .catch(() => {
                // Keep the friendly "Dropped pin" name if reverse search is unavailable.
              });
          }
        }
        setView3d(true);
        return;
      }
      // Back on the 2D map: show the spot where the 3D view ended.
      const cur = placeRef.current;
      flySeq.current += 1;
      setFlyRequest({
        lon: cur.lon,
        lat: cur.lat,
        zoom: mapViewportRef.current?.zoom ?? 12,
        token: flySeq.current,
      });
      setView3d(false);
      setProbe(null);
      setErrorMessage(null);
      setStatus('ready');
    },
    [closeMeasure, compare, showToast],
  );

  // Official heights along the measure line: climb, descent and the height profile.
  // A single point also reads the official height of that spot.
  const measureSeq = useRef(0);
  useEffect(() => {
    if (!measureOpen || measureMode !== 'distance' || measurePoints.length < 1) {
      measureSeq.current += 1;
      setMeasureProfile(null);
      setMeasureProfileLoading(false);
      return;
    }
    const seq = ++measureSeq.current;
    const controller = new AbortController();
    setMeasureProfileLoading(true);
    const timer = window.setTimeout(() => {
      const samples = sampleAlongPath(measurePoints, PROFILE_SAMPLES);
      fetchHeightsAt(samples, controller.signal)
        .then((values) => {
          if (controller.signal.aborted || seq !== measureSeq.current) return;
          setMeasureProfile({ values });
          setMeasureProfileLoading(false);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted || seq !== measureSeq.current) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          // An empty height list reads as "no official height here" in the panel.
          setMeasureProfile({ values: [] });
          setMeasureProfileLoading(false);
        });
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [measureOpen, measureMode, measurePoints]);

  // Escape closes the measure tool.
  useEffect(() => {
    if (!measureOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (helpOpen || dataOpen || installOpen || libraryOpen || settingsOpen || projectsOpen || saveKind !== null) return;
      closeMeasure();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [measureOpen, helpOpen, dataOpen, installOpen, libraryOpen, settingsOpen, projectsOpen, saveKind, closeMeasure]);

  const handleViewport = useCallback((view: MapViewport) => {
    const prev = mapViewportRef.current;
    mapViewportRef.current = view;
    if (
      prev &&
      Math.abs(prev.lat - view.lat) < 1e-6 &&
      Math.abs(prev.lon - view.lon) < 1e-6 &&
      Math.abs(prev.zoom - view.zoom) < 1e-3
    ) {
      return;
    }
    setMapViewport(view);
  }, []);

  // ——— Projects, artifacts, compare and share links ———

  const buildViewSnapshot = useCallback((): SavedViewState => {
    const viewport = mapViewportRef.current;
    const privatePlace = place.source === 'geolocation';
    return {
      place: shareablePlace(place),
      style,
      colors,
      monuments,
      area,
      exag,
      view3d,
      // The device location is never saved, and neither is a map view around it.
      ...(!view3d && !privatePlace && viewport ? { viewport } : {}),
      ...(!view3d && compare ? { compare } : {}),
    };
  }, [place, style, colors, monuments, area, exag, view3d, compare, shareablePlace]);

  /** Keep the new list in this browser. Returns false when the browser will not store it. */
  const commitProjects = useCallback((next: Project[]): boolean => {
    setProjects(next);
    return saveProjects(next);
  }, []);

  /** Download the map section around a place so it opens faster later and works offline. */
  const startAreaDownload = useCallback(
    (target: Place, targetArea: AreaPreset) => {
      if (!navigator.onLine) {
        showToast('You are offline. Connect to the internet to download an area.', 'info');
        return;
      }
      const key = placeFetchKey(target, targetArea);
      setDownloadingKey(key);
      downloadArea(target, targetArea)
        .then(() => {
          setDownloadedKeys((prev) => new Set(prev).add(key));
          // Let the 3D view pick up textures that can now come from the download.
          setTextureRev((value) => value + 1);
          showToast(
            `Area “${target.name}” (${AREA_LABEL[targetArea]}) is downloaded. Its 2D map, height colours and 3D land open faster now and work offline.`,
            'success',
          );
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          showToast(
            err instanceof DataServiceError
              ? `The area “${target.name}” is not downloaded. ${err.message}`
              : `The area “${target.name}” is not downloaded. Check your connection and try again.`,
            'error',
          );
        })
        .finally(() => {
          setDownloadingKey((cur) => (cur === key ? null : cur));
        });
    },
    [showToast],
  );

  const handleDownloadArea = useCallback(() => {
    startAreaDownload(shareablePlace(place), area);
  }, [place, area, shareablePlace, startAreaDownload]);

  const openCompare = useCallback(() => {
    closeMeasure();
    setSaveKind(null);
    setCompare({ left: 'lidar', right: 'aerial' });
  }, [closeMeasure]);

  const handleCompareChange = useCallback((next: CompareState) => {
    setCompare(next);
  }, []);

  const handleCompareClose = useCallback(() => {
    setCompare(null);
  }, []);

  const openSaveCompare = useCallback(() => {
    if (compare) setSaveKind('compare');
  }, [compare]);

  // Tell the user how a save went, including a full browser store or a full project.
  const savedToast = useCallback(
    (itemName: string, projectName: string, ok: boolean, trimmed: TrimKind, tail: string) => {
      if (!ok) {
        showToast(
          `“${itemName}” is not saved. This browser could not store your projects. Free some browser data and try again.`,
          'error',
        );
      } else if (trimmed === 'item') {
        showToast(
          `Saved “${itemName}” to “${projectName}”. The project was full, so its oldest item was removed.`,
          'success',
        );
      } else if (trimmed === 'project') {
        showToast(
          `Saved “${itemName}” to “${projectName}”. You can have ${MAX_PROJECTS} projects, so the oldest one was removed.`,
          'success',
        );
      } else {
        showToast(`Saved “${itemName}” to “${projectName}”. ${tail}`, 'success');
      }
    },
    [showToast],
  );

  const storeItem = useCallback(
    (item: ProjectItem, target: ProjectTarget) => {
      const result = addProjectItem(projects, target, item);
      const ok = commitProjects(result.projects);
      rememberProject(result.project.id);
      return { project: result.project, ok, trimmed: result.trimmed };
    },
    [projects, commitProjects],
  );

  const handleSaveView = useCallback(
    (name: string, target: ProjectTarget, download: boolean) => {
      const item: ProjectItem = { id: newId('itm'), name, createdAt: Date.now(), view: buildViewSnapshot() };
      const { project, ok, trimmed } = storeItem(item, target);
      savedToast(item.name, project.name, ok, trimmed, 'Open it again from Projects, or copy its link there.');
      if (download && ok) startAreaDownload(shareablePlace(place), area);
    },
    [place, area, shareablePlace, buildViewSnapshot, storeItem, savedToast, startAreaDownload],
  );

  const openSaveMeasure = useCallback(() => {
    setSaveKind('measure');
  }, []);

  const handleSaveMeasure = useCallback(
    (name: string, target: ProjectTarget, download: boolean) => {
      const measure: MeasureGeometry = { mode: measureMode, points: measurePoints };
      const item: ProjectItem = {
        id: newId('itm'),
        name,
        createdAt: Date.now(),
        view: buildViewSnapshot(),
        measure,
      };
      const { project, ok, trimmed } = storeItem(item, target);
      setMeasureName(item.name);
      setSaveKind(null);
      savedToast(item.name, project.name, ok, trimmed, 'Copy its link from Projects, or with the Link button.');
      if (download && ok) startAreaDownload(shareablePlace(place), area);
    },
    [place, area, shareablePlace, measureMode, measurePoints, buildViewSnapshot, storeItem, savedToast, startAreaDownload],
  );

  const handleSaveCompare = useCallback(
    (name: string, target: ProjectTarget, download: boolean) => {
      if (!compare) return;
      const item: ProjectItem = {
        id: newId('itm'),
        name,
        createdAt: Date.now(),
        view: { ...buildViewSnapshot(), view3d: false, compare },
      };
      const { project, ok, trimmed } = storeItem(item, target);
      setSaveKind(null);
      savedToast(item.name, project.name, ok, trimmed, 'Open it again from Projects, or copy its link there.');
      if (download && ok) startAreaDownload(shareablePlace(place), area);
    },
    [place, area, shareablePlace, compare, buildViewSnapshot, storeItem, savedToast, startAreaDownload],
  );

  const handleCopyMeasureLink = useCallback(async () => {
    if (measurePoints.length === 0) return;
    const url =
      window.location.origin +
      buildShareUrl(
        { place: shareablePlace(place), style, colors, monuments, area, exag, view3d },
        { measure: { mode: measureMode, points: measurePoints }, measureName },
      );
    const ok = await copyText(url);
    showToast(
      ok
        ? 'Link copied. It reopens the map with this measurement shown.'
        : 'The link could not be copied. Copy it from the address bar instead.',
      ok ? 'success' : 'error',
    );
  }, [place, shareablePlace, style, colors, monuments, area, exag, view3d, measureMode, measurePoints, measureName, showToast]);

  const handleCopyItemLink = useCallback(
    async (item: ProjectItem): Promise<boolean> => {
      const { view } = item;
      const url =
        window.location.origin +
        buildShareUrl(
          {
            place: view.place,
            style: view.style,
            colors: view.colors,
            monuments: view.monuments === true,
            area: view.area,
            exag: view.exag,
            view3d: view.compare ? false : view.view3d,
          },
          {
            measure: item.measure ?? null,
            measureName: item.name,
            viewport: item.measure ? null : (view.viewport ?? null),
            compare: item.measure ? null : (view.compare ?? null),
          },
        );
      const ok = await copyText(url);
      showToast(
        ok
          ? `Link copied for “${item.name}”. It reopens the same view.`
          : 'The link could not be copied. Open the item, then copy the address bar.',
        ok ? 'success' : 'error',
      );
      return ok;
    },
    [showToast],
  );

  const handleOpenItem = useCallback(
    (item: ProjectItem) => {
      closeMeasure();
      setProjectsOpen(false);
      setProbe(null);
      setSpotPin(null);
      const { view } = item;
      // Artifacts never hold the device location; fall back to the last real place if an old one does.
      const targetPlace = shareablePlace(view.place);
      setPlace(targetPlace);
      setStyle(view.style);
      setColors(view.colors);
      setMonuments(view.monuments === true);
      setArea(view.area);
      setExag(view.exag);
      setErrorMessage(null);
      setStatus('ready');
      flySeq.current += 1;
      const token = flySeq.current;
      const compareView = view.compare ?? null;

      if (item.measure && item.measure.points.length > 0) {
        // Reopen the measurement on the 2D map and fit it into view.
        setView3d(false);
        setCompare(null);
        setMeasureMode(item.measure.mode);
        setMeasurePoints(item.measure.points);
        setMeasureName(item.name);
        setMeasureOpen(true);
        const mapView = measureMapView(item.measure.points);
        if (mapView) setFlyRequest({ ...mapView, token });
      } else if (compareView && !view.view3d) {
        // Reopen the split map comparison on the 2D map.
        setView3d(false);
        setCompare(compareView);
        if (view.viewport) {
          setFlyRequest({ lon: view.viewport.lon, lat: view.viewport.lat, zoom: view.viewport.zoom, token });
        } else {
          setFlyRequest({ lon: targetPlace.lon, lat: targetPlace.lat, zoom: 13.4, token });
        }
      } else if (view.view3d) {
        setCompare(null);
        setView3d(true);
      } else {
        setView3d(false);
        setCompare(null);
        if (view.viewport) {
          setFlyRequest({ lon: view.viewport.lon, lat: view.viewport.lat, zoom: view.viewport.zoom, token });
        } else {
          setFlyRequest({ lon: targetPlace.lon, lat: targetPlace.lat, zoom: 13.4, token });
        }
      }
      showToast(`Opened “${item.name}”.`, 'info');
    },
    [closeMeasure, shareablePlace, showToast],
  );

  const handleCreateProject = useCallback(
    (name: string) => {
      const result = createProject(projects, name);
      const ok = commitProjects(result.projects);
      rememberProject(result.project.id);
      if (!ok) {
        showToast('The project is not saved. This browser could not store your projects.', 'error');
      } else if (result.trimmed === 'project') {
        showToast(
          `Project “${result.project.name}” created. You can have ${MAX_PROJECTS} projects, so the oldest one was removed.`,
          'success',
        );
      } else {
        showToast(`Project “${result.project.name}” created.`, 'success');
      }
    },
    [projects, commitProjects, showToast],
  );

  const handleRenameProject = useCallback(
    (projectId: string, name: string) => {
      if (!commitProjects(renameProject(projects, projectId, name))) {
        showToast('The new name is not saved. This browser could not store your projects.', 'error');
      }
    },
    [projects, commitProjects, showToast],
  );

  const handleDeleteProject = useCallback(
    (projectId: string) => {
      if (!commitProjects(removeProject(projects, projectId))) {
        showToast('The delete is not saved. This browser could not store your projects.', 'error');
      }
    },
    [projects, commitProjects, showToast],
  );

  const handleDeleteItem = useCallback(
    (projectId: string, itemId: string) => {
      if (!commitProjects(removeProjectItem(projects, projectId, itemId))) {
        showToast('The delete is not saved. This browser could not store your projects.', 'error');
      }
    },
    [projects, commitProjects, showToast],
  );

  const openProjects = useCallback(() => {
    setProjectsOpen(true);
    setSaveKind(null);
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
    showToast(
      `Height colours could not load for this view. The ${SURFACE_LABEL[styleRef.current]} is still shown without them.`,
      'info',
    );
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
    setResetSignal((value) => value + 1);
  }, []);

  const handleOutsidePick = useCallback(() => {
    showToast(
      'That spot is outside Bavaria, so there is no official height. Move the view inside Bavaria and try the coloured land.',
      'info',
    );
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

  const viewPlace = shareablePlace(place);
  const areaKey = placeFetchKey(viewPlace, area);
  const areaDownloaded = downloadedKeys.has(areaKey);
  const areaDownloading = downloadingKey === areaKey;
  const compareDefaultName = compare
    ? `${viewPlace.name} · ${STYLE_META[compare.left].short} / ${STYLE_META[compare.right].short}`
    : 'Map comparison';
  const terrainOverlayKey = terrain ? (terrain.cacheKey ?? currentKey) : null;
  const activeMonumentOverlay =
    monuments && view3d && fresh && monumentOverlay && terrainOverlayKey === monumentOverlay.key
      ? monumentOverlay.canvas
      : null;

  // Data for the temporary spot: a 2D map click or a 3D ground click.
  const clickedTarget: SpotTarget | null = view3d
    ? probe
      ? {
          lat: probe.lat,
          lon: probe.lon,
          zoom: 11.5,
          seedHeight: probe.height,
          token: 'probe-3d',
          name: spotPin?.name ?? null,
          detail: spotPin?.detail ?? null,
        }
      : null
    : spotPin
      ? {
          lat: spotPin.lat,
          lon: spotPin.lon,
          zoom: spotPin.zoom,
          token: spotPin.token,
          name: spotPin.name,
          detail: spotPin.detail,
        }
      : null;
  const clickedReport = useSpotReport(clickedTarget, monuments);

  // Data for the ground under the centre target. It waits a moment for a resting view,
  // while the 3D card still follows the terrain at once through its known height.
  const centerTarget: SpotTarget | null =
    crosshair && !measureOpen
      ? view3d
        ? center3dRaw
          ? {
              lat: center3dRaw.lat,
              lon: center3dRaw.lon,
              zoom: 11.5,
              seedHeight: center3dRaw.height,
              token: 'centre-3d',
            }
          : null
        : mapViewport
          ? { lat: mapViewport.lat, lon: mapViewport.lon, zoom: mapViewport.zoom, token: 'centre-2d' }
          : { lat: place.lat, lon: place.lon, zoom: 13.5, token: 'centre-2d' }
      : null;
  const centreReport = useSpotReport(centerTarget, monuments, view3d ? 420 : 220);

  return (
    <div className="app">
      <Sidebar
        isMobileUi={isMobileUi}
        place={place}
        locating={locating}
        projects={projects}
        onSelectPlace={handleSelectPlace}
        onOpenLibrary={() => setLibraryOpen(true)}
        onOpenData={openData}
        onNearMe={handleNearMe}
        onMapPick={handleMapPick}
        onOpenProjects={openProjects}
        onOpenItem={handleOpenItem}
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
        colors={colors}
        monuments={monuments}
        monumentOverlay={activeMonumentOverlay}
        area={area}
        exag={exag}
        spin={spin}
        probe={probe}
        offline={!online}
        resetSignal={resetSignal}
        view3d={view3d}
        compare={compare}
        areaDownloaded={areaDownloaded}
        areaDownloading={areaDownloading}
        downloadKey={areaDownloaded ? areaKey : null}
        textureRev={textureRev}
        surfaceLoading={surfaceLoading}
        pinHeight={pinHeight}
        pinHeightStatus={pinHeightStatus}
        overlayInfo={overlayInfo}
        overlayLoading={overlayLoading}
        flyRequest={flyRequest}
        initialView={initial.initialView}
        measureOpen={measureOpen}
        measureMode={measureMode}
        measurePoints={measurePoints}
        measureName={measureName}
        measureProfile={measureProfile}
        measureProfileLoading={measureProfileLoading}
        onStyle={handleStyleChange}
        onColors={handleColorsChange}
        onMonuments={handleMonumentsChange}
        crosshair={crosshair}
        spotReport={clickedReport}
        externalSpot={
          view3d && fresh && terrain && spotPin
            ? { lat: spotPin.lat, lon: spotPin.lon, token: spotPin.token }
            : null
        }
        centreReport={centreReport}
        onCrosshair={handleCrosshairChange}
        onSpotClose={handleSpotClose}
        onCenterSpot={handleCenterSpot}
        onArea={handleAreaChange}
        onExag={handleExagChange}
        onSpin={setSpin}
        onResetView={handleResetView}
        onProbe={handleProbe}
        onOutsidePick={handleOutsidePick}
        onUserInteract={handleUserInteract}
        onToggleSpin={handleToggleSpin}
        onRequestClearProbe={() => handleProbe(null)}
        onOpenSettings={openSettings}
        onOpenHelp={openHelp}
        onOpenData={openData}
        onInstall={handleInstallClick}
        onRetry={handleRetry}
        onView={handleViewChange}
        onMapPick={handleSpotClick}
        onSummitPick={handleSummitPick}
        onCityPick={handleCityPick}
        onCompareOpen={openCompare}
        onCompareChange={handleCompareChange}
        onCompareClose={handleCompareClose}
        onCompareSave={openSaveCompare}
        onDownloadArea={handleDownloadArea}
        onOverlayInfo={handleOverlayInfo}
        onOverlayLoading={handleOverlayLoading}
        onOverlayError={handleOverlayError}
        onViewport={handleViewport}
        onToggleMeasure={handleMeasureToggle}
        onMeasurePoint={handleMeasurePoint}
        onMeasureMove={handleMeasureMove}
        onMeasureMode={handleMeasureMode}
        onMeasureUndo={handleMeasureUndo}
        onMeasureClear={handleMeasureClear}
        onMeasureSave={openSaveMeasure}
        onMeasureCopyLink={() => void handleCopyMeasureLink()}
        onMeasureClose={closeMeasure}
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
        colors={colors}
        monuments={monuments}
        area={area}
        exag={exag}
        spin={spin}
        is3d={view3d}
        areaDownloaded={areaDownloaded}
        areaDownloading={areaDownloading}
        onStyle={handleStyleChange}
        onColors={handleColorsChange}
        onMonuments={handleMonumentsChange}
        onArea={handleAreaChange}
        onExag={handleExagChange}
        onSpin={setSpin}
        onReset={handleResetView}
        onDownloadArea={handleDownloadArea}
      />
      <ProjectsModal
        open={projectsOpen}
        onClose={() => setProjectsOpen(false)}
        projects={projects}
        place={viewPlace}
        onSaveView={handleSaveView}
        onOpenItem={handleOpenItem}
        onCopyItemLink={handleCopyItemLink}
        onCreateProject={handleCreateProject}
        onRenameProject={handleRenameProject}
        onDeleteProject={handleDeleteProject}
        onDeleteItem={handleDeleteItem}
      />
      <SaveArtifactModal
        open={saveKind !== null}
        kind={saveKind ?? 'measure'}
        defaultName={
          saveKind === 'compare'
            ? compareDefaultName
            : (measureName ?? defaultMeasureName({ mode: measureMode, points: measurePoints }, viewPlace.name))
        }
        projects={projects}
        onClose={() => setSaveKind(null)}
        onSave={(name, target, download) => {
          if (saveKind === 'compare') handleSaveCompare(name, target, download);
          else handleSaveMeasure(name, target, download);
        }}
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
