import { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Box,
  CircleAlert,
  CircleHelp,
  Columns2,
  Crosshair,
  Database,
  Download,
  Info,
  Landmark,
  LoaderCircle,
  Map as MapIcon,
  Mountain,
  MousePointer2,
  Palette,
  RefreshCw,
  Ruler,
  SlidersHorizontal,
  TriangleAlert,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AreaPreset,
  CompareState,
  ExagPreset,
  OverlayInfo,
  Place,
  ProbeInfo,
  SpotReport,
  SurfaceStyle,
  TerrainPayload,
  TerrainSurface,
  ViewKind,
} from '../types';
import {
  AREA_LABEL,
  COLORS_META,
  EXAGGERATION,
  MONUMENTS_META,
  STYLE_META,
} from '../types';
import type { City } from '../data/cities';
import { CATEGORY_META, PLACES_BY_ID } from '../data/places';
import { formatMeters } from '../lib/format';
import { relativeHeightGradient } from '../lib/palette';
import type { MeasureMode, MeasurePoint, MeasureProfile } from '../lib/measure';
import type { MapViewport } from '../lib/projects';
import type { Summit } from '../lib/summits';
import { LogoMark } from './Logo';
import { MapView, type FlyRequest, type InitialMapView } from './MapView';
import { MeasurePanel } from './MeasurePanel';
import { SpotCard } from './SpotCard';
import { TerrainCanvas, type TerrainCanvasHandle } from './TerrainCanvas';
import { StyleGlyph, ViewSettings } from './ViewSettings';

const STYLES: SurfaceStyle[] = ['aerial', 'lidar', 'historic'];

export type PinHeightStatus = 'loading' | 'ready' | 'none' | 'error';

interface StageProps {
  isMobileUi: boolean;
  fullDock: boolean;
  place: Place;
  terrain: TerrainPayload | null;
  fresh: boolean;
  status: 'loading' | 'ready' | 'error';
  errorMessage: string | null;
  style: SurfaceStyle;
  colors: boolean;
  monuments: boolean;
  /** Centre target shown: read height, place and site data at the middle of the view. */
  crosshair: boolean;
  /** Data for the temporary 2D spot pin or the 3D probe. */
  spotReport: SpotReport | null;
  /** A temporary pin from search or the 2D map, placed on the 3D land when it is ready. */
  externalSpot: { lat: number; lon: number; token: number | string } | null;
  /** Data for the spot under the centre target. */
  centreReport: SpotReport | null;
  monumentOverlay: HTMLCanvasElement | null;
  area: AreaPreset;
  exag: ExagPreset;
  spin: boolean;
  probe: ProbeInfo | null;
  offline: boolean;
  resetSignal: number;
  view3d: boolean;
  compare: CompareState | null;
  areaDownloaded: boolean;
  areaDownloading: boolean;
  downloadKey: string | null;
  textureRev: number;
  surfaceLoading: boolean;
  pinHeight: number | null;
  pinHeightStatus: PinHeightStatus;
  overlayInfo: OverlayInfo | null;
  overlayLoading: boolean;
  flyRequest: FlyRequest | null;
  initialView: InitialMapView;
  measureOpen: boolean;
  measureMode: MeasureMode;
  measurePoints: MeasurePoint[];
  measureName: string | null;
  measureProfile: MeasureProfile | null;
  measureProfileLoading: boolean;
  onStyle(style: SurfaceStyle): void;
  onColors(colors: boolean): void;
  onMonuments(monuments: boolean): void;
  onCrosshair(crosshair: boolean): void;
  onSpotClose(): void;
  onCenterSpot(info: { lat: number; lon: number; height: number } | null): void;
  onArea(area: AreaPreset): void;
  onExag(exag: ExagPreset): void;
  onSpin(spin: boolean): void;
  onResetView(): void;
  onProbe(probe: ProbeInfo | null): void;
  onOutsidePick(): void;
  onUserInteract(): void;
  onToggleSpin(): void;
  onRequestClearProbe(): void;
  onOpenSettings(): void;
  onOpenHelp(): void;
  onOpenData(): void;
  onInstall(): void;
  onRetry(): void;
  onView(view: ViewKind): void;
  onMapPick(lat: number, lon: number, zoom: number): void;
  onSummitPick(summit: Summit): void;
  onCityPick(city: City): void;
  onCompareOpen(): void;
  onCompareChange(next: CompareState): void;
  onCompareClose(): void;
  onCompareSave(): void;
  onDownloadArea(): void;
  onOverlayInfo(info: OverlayInfo | null): void;
  onOverlayLoading(loading: boolean): void;
  onOverlayError(): void;
  onViewport(view: MapViewport): void;
  onToggleMeasure(): void;
  onMeasurePoint(lat: number, lon: number): void;
  onMeasureMove(index: number, lat: number, lon: number): void;
  onMeasureMode(mode: MeasureMode): void;
  onMeasureUndo(): void;
  onMeasureClear(): void;
  onMeasureSave(): void;
  onMeasureCopyLink(): void;
  onMeasureClose(): void;
}

export function Stage({
  isMobileUi,
  fullDock,
  place,
  terrain,
  fresh,
  status,
  errorMessage,
  style,
  colors,
  monuments,
  crosshair,
  spotReport,
  externalSpot,
  centreReport,
  monumentOverlay,
  area,
  exag,
  spin,
  probe,
  offline,
  resetSignal,
  view3d,
  compare,
  areaDownloaded,
  areaDownloading,
  downloadKey,
  textureRev,
  surfaceLoading,
  pinHeight,
  pinHeightStatus,
  overlayInfo,
  overlayLoading,
  flyRequest,
  initialView,
  measureOpen,
  measureMode,
  measurePoints,
  measureName,
  measureProfile,
  measureProfileLoading,
  onStyle,
  onColors,
  onMonuments,
  onCrosshair,
  onSpotClose,
  onCenterSpot,
  onArea,
  onExag,
  onSpin,
  onResetView,
  onProbe,
  onOutsidePick,
  onUserInteract,
  onToggleSpin,
  onRequestClearProbe,
  onOpenSettings,
  onOpenHelp,
  onOpenData,
  onInstall,
  onRetry,
  onView,
  onMapPick,
  onSummitPick,
  onCityPick,
  onCompareOpen,
  onCompareChange,
  onCompareClose,
  onCompareSave,
  onDownloadArea,
  onOverlayInfo,
  onOverlayLoading,
  onOverlayError,
  onViewport,
  onToggleMeasure,
  onMeasurePoint,
  onMeasureMove,
  onMeasureMode,
  onMeasureUndo,
  onMeasureClear,
  onMeasureSave,
  onMeasureCopyLink,
  onMeasureClose,
}: StageProps) {
  const canvasRef = useRef<TerrainCanvasHandle>(null);
  const probeTagRef = useRef<HTMLDivElement>(null);
  const [azimuth, setAzimuth] = useState(0);

  const isMap = !view3d;
  const cachedPlace = PLACES_BY_ID[place.id];
  const effectiveKnownHeight = place.knownHeight ?? cachedPlace?.knownHeight;
  // Height colours are a layer on top of any surface; in 3D that layer is the 'heights' texture.
  const effective3d: TerrainSurface = colors ? 'heights' : style;
  const measureActive = isMap && measureOpen;
  const targetActive = crosshair && !measureActive;
  // On phones the 2D pin card sits above the bottom sheet instead of inside the map.
  const mobilePinCard = isMobileUi && isMap && spotReport != null;

  useEffect(() => {
    if (!probe) canvasRef.current?.clearProbe();
  }, [probe]);

  // The 3D probe card changes height when its data arrives; keep it inside the view.
  useEffect(() => {
    if (probe && spotReport) canvasRef.current?.refreshProbeLabel();
  }, [probe, spotReport]);

  const liveHeight = view3d && fresh && terrain ? (terrain.heights.pinHeight ?? terrain.heights.centerHeight) : null;
  const shownHeight = isMap
    ? (pinHeight ?? effectiveKnownHeight ?? null)
    : (liveHeight ?? effectiveKnownHeight ?? null);
  const heightPending = isMap
    ? pinHeightStatus === 'loading' && shownHeight == null
    : status === 'loading' && shownHeight == null;
  const boundary = view3d && fresh && terrain ? terrain.heights.hasMissing : false;
  const refreshing = view3d && status === 'loading' && !!terrain && !fresh;
  const initialLoading = view3d && status === 'loading' && !terrain;
  const surfaceName =
    effective3d === 'aerial'
      ? 'aerial photo'
      : effective3d === 'lidar'
        ? 'LiDAR relief image'
        : effective3d === 'historic'
          ? 'historical map'
          : 'height colours';
  const surfaceNotice = view3d && fresh && surfaceLoading && !offline && !errorMessage;
  const mapBusyNotice = isMap && overlayLoading && colors && !offline;
  const showCompactControls = isMobileUi || !fullDock;
  const Heading = isMobileUi ? 'h1' : 'h2';
  const overlayShown = isMap && colors && overlayInfo != null;

  const heightChip = (
    <span className="meta-chip meta-chip--height">
      {shownHeight != null ? (
        <>
          <Mountain size={14} aria-hidden="true" />
          <span>
            <strong>{formatMeters(shownHeight)}</strong> at centre
          </span>
        </>
      ) : heightPending ? (
        <>
          <LoaderCircle size={14} className="spin" aria-hidden="true" />
          <span>Reading height…</span>
        </>
      ) : isMap && pinHeightStatus === 'none' ? (
        <>
          <Info size={14} aria-hidden="true" />
          <span>No official height here</span>
        </>
      ) : isMap && pinHeightStatus === 'error' ? (
        <>
          <Mountain size={14} aria-hidden="true" />
          <span>Height unavailable</span>
        </>
      ) : status === 'error' ? (
        <>
          <Mountain size={14} aria-hidden="true" />
          <span>Height unavailable</span>
        </>
      ) : (
        <>
          <LoaderCircle size={14} className="spin" aria-hidden="true" />
          <span>Reading height…</span>
        </>
      )}
    </span>
  );

  const boundaryChip = boundary ? (
    <span
      className="meta-chip meta-chip--soft"
      title="Beige areas lie outside Bavaria, where the official data stops."
    >
      <Info size={13} aria-hidden="true" />
      <span>Edge of Bavaria</span>
    </span>
  ) : null;

  const canvasLabel =
    status === 'loading' && !terrain
      ? `3D terrain viewer. Loading ${place.name}.`
      : `3D terrain of ${place.name}, made from official Bavarian LiDAR heights. Drag with one finger or the left mouse button, or use W, A, S and D, to move the land. Pinch or scroll to zoom. Twist with two fingers, use the right mouse button or the arrow keys to turn, plus and minus to zoom, double-click the ground to zoom in on a spot, Enter reads the spot at the centre, and 0 resets the view. Hold or click the ground to open a temporary pin with the height and site data of that spot.`;

  const showStats = view3d && fresh && terrain != null;
  const showHint = !isMobileUi && showStats;
  // In 3D the height colours own the land texture, so a surface can only change while they are off.
  const surfacesLocked = view3d && colors;
  const colorsButton = (extraClass: string) => (
    <button
      type="button"
      className={`quick-style__btn quick-style__btn--colors ${extraClass} ${colors ? 'is-selected' : ''}`}
      aria-pressed={colors}
      aria-label={COLORS_META.label}
      title={
        compare
          ? `${COLORS_META.label} — off while you compare two maps; close Compare to use them again`
          : `${COLORS_META.label} — ${COLORS_META.blurb}`
      }
      onClick={() => onColors(!colors)}
    >
      <Palette size={17} aria-hidden="true" />
      <span>Colours</span>
    </button>
  );

  return (
    <main
      className={`stage ${isMap ? 'stage--map' : 'stage--3d'} ${isMobileUi ? 'stage--mobile' : ''} ${
        showCompactControls ? 'stage--compact' : ''
      } ${targetActive ? 'is-targeting' : ''} ${mobilePinCard ? 'has-spot-card' : ''} ${
        measureActive ? 'stage--measuring' : ''
      } ${status === 'error' && view3d ? 'is-error' : ''}`}
      aria-label={isMap ? 'Map of Bavaria' : '3D terrain viewer'}
      aria-busy={view3d && status === 'loading'}
    >
      {view3d && <div className="stage-sky" aria-hidden="true" />}

      <div className={`map-layer ${isMap ? '' : 'is-hidden'}`} aria-hidden={!isMap}>
        <MapView
          active={isMap}
          style={style}
          colors={colors}
          monuments={monuments}
          compare={compare}
          downloadKey={downloadKey}
          initialView={initialView}
          flyRequest={flyRequest}
          measureActive={measureActive}
          measureMode={measureMode}
          measurePoints={measurePoints}
          spot={spotReport}
          onPick={onMapPick}
          onSpotClose={onSpotClose}
          onSummitPick={onSummitPick}
          onCityPick={onCityPick}
          onMeasurePoint={onMeasurePoint}
          onMeasureMove={onMeasureMove}
          onOverlayInfo={onOverlayInfo}
          onOverlayLoading={onOverlayLoading}
          onOverlayError={onOverlayError}
          onViewport={onViewport}
        />
      </div>

      {view3d && (
        <div className="canvas-layer">
          <TerrainCanvas
            ref={canvasRef}
            terrain={terrain}
            style={effective3d}
            textureRev={textureRev}
            monuments={monuments}
            monumentOverlay={monumentOverlay}
            exaggeration={EXAGGERATION[exag]}
            spin={spin}
            reserveRightPx={!isMobileUi && fullDock ? 264 : 0}
            resetSignal={resetSignal}
            probeLabelRef={probeTagRef}
            ariaLabel={canvasLabel}
            externalSpot={externalSpot}
            onProbe={onProbe}
            onOutsidePick={onOutsidePick}
            onUserInteract={onUserInteract}
            onAzimuth={setAzimuth}
            onToggleSpin={onToggleSpin}
            onRequestClearProbe={onRequestClearProbe}
            onRequestReset={onResetView}
            centerProbe={targetActive}
            onCenterSpot={onCenterSpot}
          />

          <div
            ref={probeTagRef}
            className={`probe-tag ${probe && spotReport ? 'has-card' : ''}`}
            role="status"
            aria-live="polite"
          >
            {probe && spotReport && (
              <SpotCard report={spotReport} variant="probe" onClose={() => onProbe(null)} />
            )}
          </div>
        </div>
      )}

      {targetActive && !spotReport && (
        <>
          <div className="center-cross" aria-hidden="true">
            <span className="center-cross__ring" />
          </div>
          {centreReport && (
            <div className="center-spot">
              <SpotCard report={centreReport} variant="centre" />
            </div>
          )}
        </>
      )}

      {mobilePinCard && spotReport && (
        <div className="mobile-spot-card">
          <SpotCard report={spotReport} variant="pin" onClose={onSpotClose} />
        </div>
      )}

      {isMobileUi ? (
        <>
          <div className="mobile-topbar">
            <div className="mobile-brand">
              <LogoMark size={27} />
              <span>Gipfelblick</span>
            </div>
            <div className="mobile-actions">
              {isMap && (
                <button
                  type="button"
                  className={`glass-icon-btn ${measureActive ? 'is-on' : ''}`}
                  onClick={onToggleMeasure}
                  aria-label={measureActive ? 'Close measure' : 'Measure distance or area'}
                  aria-pressed={measureActive}
                  title={measureActive ? 'Close measure' : 'Measure distance or area'}
                >
                  <Ruler size={18} aria-hidden="true" />
                </button>
              )}
              {isMap && (
                <button
                  type="button"
                  className={`glass-icon-btn ${compare ? 'is-on' : ''}`}
                  onClick={compare ? onCompareClose : onCompareOpen}
                  aria-label={compare ? 'Close compare' : 'Compare two map types'}
                  aria-pressed={!!compare}
                  title={compare ? 'Close compare' : 'Compare two map types'}
                >
                  <Columns2 size={18} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className={`glass-icon-btn glass-toggle-btn ${view3d ? 'is-on' : ''}`}
                onClick={() => onView(view3d ? 'map' : '3d')}
                aria-label={view3d ? 'Show 2D map' : 'Show 3D terrain'}
                aria-pressed={view3d}
                title={view3d ? 'Back to the 2D map' : 'Lift the land into 3D'}
              >
                {view3d ? <MapIcon size={17} aria-hidden="true" /> : <Box size={17} aria-hidden="true" />}
                <span>{view3d ? 'Map' : '3D'}</span>
              </button>
              <button
                type="button"
                className="glass-icon-btn"
                onClick={onOpenHelp}
                aria-label="How it works"
                title="How it works"
              >
                <CircleHelp size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="glass-icon-btn glass-icon-btn--accent"
                onClick={onInstall}
                aria-label="Install app"
                title="Install app"
              >
                <Download size={18} aria-hidden="true" />
              </button>
            </div>
          </div>

          <header className="stage-place stage-place--mobile">
            <p className="stage-eyebrow">
              <span className="eyebrow__dot" aria-hidden="true" />
              {CATEGORY_META[place.category].label} · {place.region}
            </p>
            <Heading className="place-title">{place.name}</Heading>
            {place.localName && <p className="place-local-mobile">{place.localName}</p>}
            <div className="place-meta place-meta--mobile">
              {heightChip}
              {boundaryChip}
            </div>
          </header>
        </>
      ) : (
        <div className="stage-top">
          <header className="stage-place">
            <p className="stage-eyebrow">
              <span className="eyebrow__dot" aria-hidden="true" />
              {CATEGORY_META[place.category].label} · {place.region}
            </p>
            <Heading className="place-title">{place.name}</Heading>
            {place.localName && <p className="place-local">{place.localName}</p>}
            <p className="place-desc">{place.description}</p>
            <div className="place-meta">
              {heightChip}
              {boundaryChip}
            </div>
          </header>

          <div className="stage-actions">
            <button type="button" className="action-pill" onClick={onOpenHelp} title="How it works" aria-label="How it works">
              <CircleHelp size={16} aria-hidden="true" />
              <span className="action-label">Help</span>
            </button>
            <button type="button" className="action-pill" onClick={onOpenData} title="Data and sources" aria-label="Data and sources">
              <Database size={16} aria-hidden="true" />
              <span className="action-label">Data</span>
            </button>
            <button
              type="button"
              className="action-pill action-pill--primary"
              onClick={onInstall}
              title="Install app"
              aria-label="Install app"
            >
              <Download size={16} aria-hidden="true" />
              <span>Install app</span>
            </button>
          </div>
        </div>
      )}

      {isMobileUi && !measureActive && (
        <button
          type="button"
          className={`target-pill target-pill--mobile ${crosshair ? 'is-on' : ''}`}
          aria-pressed={crosshair}
          onClick={() => onCrosshair(!crosshair)}
          aria-label="Centre target"
          title={
            crosshair
              ? 'Centre target on — read the spot in the middle of the view'
              : 'Centre target — read height, place and site info at the middle of the view'
          }
        >
          <Crosshair size={15} aria-hidden="true" />
          <span>Target</span>
        </button>
      )}

      {!isMobileUi && (
        <div className="stage-toolbar" role="group" aria-label="View">
          <div className="seg-pill view-switch" role="group" aria-label="Map or 3D">
            <button
              type="button"
              className={isMap ? 'is-selected' : ''}
              aria-pressed={isMap}
              title="2D map — pan and zoom freely over all of Bavaria"
              onClick={() => onView('map')}
            >
              <MapIcon size={14} aria-hidden="true" />
              <span>Map</span>
            </button>
            <button
              type="button"
              className={view3d ? 'is-selected' : ''}
              aria-pressed={view3d}
              title="3D terrain — tilt, spin and lift the land"
              onClick={() => onView('3d')}
            >
              <Box size={14} aria-hidden="true" />
              <span>3D</span>
            </button>
          </div>
          <button
            type="button"
            className={`target-pill ${targetActive ? 'is-on' : ''}`}
            aria-pressed={crosshair}
            onClick={() => onCrosshair(!crosshair)}
            aria-label="Centre target"
            title={
              crosshair
                ? 'Centre target on — read the spot in the middle of the view'
                : 'Centre target — read height, place and site info at the middle of the view'
            }
          >
            <Crosshair size={15} aria-hidden="true" />
            <span>Target</span>
          </button>
        </div>
      )}

      {showCompactControls ? (
        <div className="quick-style" role="group" aria-label="Surface and view settings">
          {STYLES.map((item) => {
            const selected = item === style;
            const meta = STYLE_META[item];
            return (
              <button
                key={item}
                type="button"
                className={`quick-style__btn ${selected ? 'is-selected' : ''}`}
                aria-pressed={selected}
                aria-label={meta.label}
                title={
                  surfacesLocked
                    ? `${meta.label} — turn Height colours off to change the 3D surface`
                    : `${meta.label} — ${meta.blurb}`
                }
                disabled={surfacesLocked}
                onClick={() => onStyle(item)}
              >
                <StyleGlyph style={item} size={17} />
                <span>{meta.short}</span>
              </button>
            );
          })}
          {colorsButton('')}
          <button
            type="button"
            className={`quick-style__btn ${monuments ? 'is-selected' : ''}`}
            aria-pressed={monuments}
            aria-label={MONUMENTS_META.label}
            title={`${MONUMENTS_META.label} — ${MONUMENTS_META.blurb}`}
            onClick={() => onMonuments(!monuments)}
          >
            <Landmark size={17} aria-hidden="true" />
            <span>Monum.</span>
          </button>
          <span className="quick-style__sep" aria-hidden="true" />
          <button
            type="button"
            className="quick-style__btn quick-style__btn--view"
            onClick={onOpenSettings}
            aria-label="Open view settings"
            title="Surface and view settings"
          >
            <SlidersHorizontal size={17} aria-hidden="true" />
            <span>View</span>
          </button>
        </div>
      ) : (
        <aside className="view-dock" aria-label="View settings">
          <div className="view-dock__head">
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>View settings</span>
          </div>
          <ViewSettings
            style={style}
            colors={colors}
            monuments={monuments}
            area={area}
            exag={exag}
            spin={spin}
            is3d={view3d}
            areaDownloaded={areaDownloaded}
            areaDownloading={areaDownloading}
            onStyle={onStyle}
            onColors={onColors}
            onMonuments={onMonuments}
            onArea={onArea}
            onExag={onExag}
            onSpin={onSpin}
            onReset={onResetView}
            onDownloadArea={onDownloadArea}
          />
        </aside>
      )}

      {!isMobileUi && (
        <div className="stage-bottom">
          {showStats && terrain && (
            <div className="stats-pill" aria-label="Terrain summary">
              <span className="stat" title="Lowest ground in view">
                <small>Low</small>
                <strong>{formatMeters(terrain.heights.min)}</strong>
              </span>
              {effective3d === 'heights' && (
                <span className="legend-bar" style={{ background: relativeHeightGradient() }} aria-hidden="true" />
              )}
              <span className="stat" title="Highest ground in view">
                <small>High</small>
                <strong>{formatMeters(terrain.heights.max)}</strong>
              </span>
              <span className="stats-divider" aria-hidden="true" />
              <span className="stat stat--area" title="Width and depth of the land shown">
                <small>Area</small>
                <strong>{AREA_LABEL[area]}</strong>
              </span>
            </div>
          )}

          {isMap && (
            <div className="stage-bottom__map">
              {overlayShown && overlayInfo && (
                <div className="stats-pill stats-pill--map" aria-label="Height colours summary">
                  <span className="stat" title="Lowest ground in this map view">
                    <small>Low</small>
                    <strong>{formatMeters(overlayInfo.min)}</strong>
                  </span>
                  <span
                    className="legend-bar"
                    style={{ background: relativeHeightGradient() }}
                    aria-hidden="true"
                  />
                  <span className="stat" title="Highest ground in this map view">
                    <small>High</small>
                    <strong>{formatMeters(overlayInfo.max)}</strong>
                  </span>
                  <span className="stats-divider" aria-hidden="true" />
                  <span className="stat stat--area" title="Distance between contour lines">
                    <small>Contours</small>
                    <strong>every {overlayInfo.interval} m</strong>
                  </span>
                </div>
              )}
              <div className="stage-credit">
                © Bayerische Vermessungsverwaltung · CC BY 4.0 · Data changed · Summits © OpenStreetMap
                {monuments
                  ? ' · Bodendenkmäler © BLfD (CC BY-ND 4.0) · Naturdenkmäler © LfU Bayern (CC BY 4.0)'
                  : ''}
              </div>
            </div>
          )}

          {showHint && (
            <div className="stage-hint">
              <MousePointer2 size={14} aria-hidden="true" />
              <span>Drag or WASD to move · Right-drag or arrows to turn · Scroll to zoom in close · Hold or click to open a spot card · Double-click to zoom in</span>
            </div>
          )}

          {view3d && (
            <button
              type="button"
              className="compass"
              onClick={onResetView}
              aria-label="Reset view to the starting angle"
              title="Reset view"
            >
              <span className="compass-north" style={{ transform: `rotate(${azimuth.toFixed(1)}deg)` }}>
                <span className="compass-arrow" aria-hidden="true" />
                <span className="compass-label">N</span>
              </span>
            </button>
          )}
        </div>
      )}

      {isMap && !isMobileUi && (
        <>
          <button
            type="button"
            className={`compare-fab ${compare ? 'is-on' : ''}`}
            onClick={compare ? onCompareClose : onCompareOpen}
            aria-pressed={!!compare}
            aria-label={compare ? 'Close compare' : 'Compare two map types'}
            title={compare ? 'Close compare' : 'Compare two map types with a divider'}
          >
            <Columns2 size={16} aria-hidden="true" />
            <span>Compare</span>
          </button>
          <button
            type="button"
            className={`measure-fab ${measureActive ? 'is-on' : ''}`}
            onClick={onToggleMeasure}
            aria-pressed={measureActive}
            aria-label={measureActive ? 'Close measure' : 'Measure distance or area'}
            title={measureActive ? 'Close measure' : 'Measure distance or area'}
          >
            <Ruler size={16} aria-hidden="true" />
            <span>Measure</span>
          </button>
        </>
      )}

      {isMap && compare && (
        <div className="compare-bar" role="group" aria-label="Compare two map types">
          <label>
            <span>Left</span>
            <select
              value={compare.left}
              aria-label="Left map type"
              onChange={(e) => onCompareChange({ ...compare, left: e.target.value as SurfaceStyle })}
            >
              {STYLES.map((item) => (
                <option key={item} value={item}>
                  {STYLE_META[item].label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Right</span>
            <select
              value={compare.right}
              aria-label="Right map type"
              onChange={(e) => onCompareChange({ ...compare, right: e.target.value as SurfaceStyle })}
            >
              {STYLES.map((item) => (
                <option key={item} value={item}>
                  {STYLE_META[item].label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="compare-bar__btn compare-bar__btn--primary"
            onClick={onCompareSave}
            aria-label="Save this map comparison as an artifact"
            title="Save this comparison in a project"
          >
            <BookmarkPlus size={14} aria-hidden="true" />
            <span>Save</span>
          </button>
          <button
            type="button"
            className="compare-bar__close"
            onClick={onCompareClose}
            aria-label="Close compare"
            title="Close compare"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}

      {measureActive && (
        <MeasurePanel
          mode={measureMode}
          points={measurePoints}
          profile={measureProfile}
          profileLoading={measureProfileLoading}
          name={measureName}
          onMode={onMeasureMode}
          onUndo={onMeasureUndo}
          onClear={onMeasureClear}
          onSave={onMeasureSave}
          onCopyLink={onMeasureCopyLink}
          onClose={onMeasureClose}
        />
      )}

      {offline && (
        <div className="top-notice top-notice--offline" role="status">
          <WifiOff size={15} aria-hidden="true" />
          <span>You&rsquo;re offline. Reconnect to load official terrain.</span>
        </div>
      )}

      {!offline && refreshing && !errorMessage && (
        <div className="top-notice" role="status">
          <LoaderCircle size={15} className="spin" aria-hidden="true" />
          <span>Updating terrain…</span>
        </div>
      )}

      {surfaceNotice && (
        <div className="top-notice" role="status">
          <LoaderCircle size={15} className="spin" aria-hidden="true" />
          <span>Loading the {surfaceName}…</span>
        </div>
      )}

      {mapBusyNotice && (
        <div className="top-notice" role="status">
          <LoaderCircle size={15} className="spin" aria-hidden="true" />
          <span>Reading heights for colours…</span>
        </div>
      )}

      {initialLoading && (
        <div className="stage-loader">
          <div className="loader-card">
            <div className="loader-orbit" aria-hidden="true">
              <span />
              <span />
              <span />
              <LoaderCircle size={18} className="spin loader-orbit__spin" />
            </div>
            <div>
              <strong>Raising the terrain…</strong>
              <p>Fetching official heights for {place.name}.</p>
            </div>
          </div>
        </div>
      )}

      {view3d && status === 'error' && (
        <div className="stage-error" role="alert">
          <div className="error-card">
            <span className="error-card__icon" aria-hidden="true">
              {offline ? <WifiOff size={22} /> : <TriangleAlert size={22} />}
            </span>
            <p className="error-card__eyebrow">{offline ? 'No connection' : 'Data service'}</p>
            <h3>We couldn&rsquo;t load this place</h3>
            <p>{errorMessage ?? 'The official data service did not answer. Please try again in a moment.'}</p>
            <button type="button" className="btn-primary" onClick={onRetry}>
              <RefreshCw size={16} aria-hidden="true" />
              <span>Try again</span>
            </button>
            <p className="error-card__hint">
              <CircleAlert size={13} aria-hidden="true" />
              You can also go back to the map or pick another place while you wait.
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
