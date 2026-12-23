import { useEffect, useRef, useState } from 'react';
import {
  CircleAlert,
  CircleHelp,
  Database,
  Download,
  Info,
  LoaderCircle,
  Mountain,
  MousePointer2,
  RefreshCw,
  SlidersHorizontal,
  TriangleAlert,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AreaPreset,
  ExagPreset,
  ProbeInfo,
  SurfaceStyle,
  TerrainPayload,
} from '../types';
import {
  AREA_LABEL,
  EXAGGERATION,
  STYLE_META,
} from '../types';
import { CATEGORY_META, PLACES_BY_ID } from '../data/places';
import { formatCoord, formatMeters } from '../lib/format';
import { absoluteHeightGradient, relativeHeightGradient } from '../lib/palette';
import { LogoMark } from './Logo';
import { TerrainCanvas, type TerrainCanvasHandle } from './TerrainCanvas';
import { StyleGlyph, ViewSettings } from './ViewSettings';

const STYLES: SurfaceStyle[] = ['aerial', 'lidar', 'historic', 'heights'];

interface StageProps {
  isMobileUi: boolean;
  fullDock: boolean;
  placeId: string;
  placeName: string;
  placeLocalName?: string;
  placeCategory: keyof typeof CATEGORY_META;
  placeRegion: string;
  placeDescription: string;
  placeKnownHeight?: number;
  terrain: TerrainPayload | null;
  fresh: boolean;
  status: 'loading' | 'ready' | 'error';
  errorMessage: string | null;
  style: SurfaceStyle;
  area: AreaPreset;
  exag: ExagPreset;
  spin: boolean;
  probe: ProbeInfo | null;
  offline: boolean;
  resetSignal: number;
  onStyle(style: SurfaceStyle): void;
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
}

export function Stage({
  isMobileUi,
  fullDock,
  placeId,
  placeName,
  placeLocalName,
  placeCategory,
  placeRegion,
  placeDescription,
  placeKnownHeight,
  terrain,
  fresh,
  status,
  errorMessage,
  style,
  area,
  exag,
  spin,
  probe,
  offline,
  resetSignal,
  onStyle,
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
}: StageProps) {
  const canvasRef = useRef<TerrainCanvasHandle>(null);
  const probeTagRef = useRef<HTMLDivElement>(null);
  const [azimuth, setAzimuth] = useState(0);

  const cachedPlace = PLACES_BY_ID[placeId];
  const effectiveKnownHeight = placeKnownHeight ?? cachedPlace?.knownHeight;

  useEffect(() => {
    if (!probe) canvasRef.current?.clearProbe();
  }, [probe]);

  const liveHeight = fresh && terrain ? (terrain.heights.pinHeight ?? terrain.heights.centerHeight) : null;
  const shownHeight = liveHeight ?? effectiveKnownHeight ?? null;
  const boundary = fresh && terrain ? terrain.heights.hasMissing : false;
  const refreshing = status === 'loading' && !!terrain && !fresh;
  const initialLoading = status === 'loading' && !terrain;
  const showCompactControls = isMobileUi || !fullDock;
  const Heading = isMobileUi ? 'h1' : 'h2';

  const heightChip = (
    <span className="meta-chip meta-chip--height">
      {shownHeight != null ? (
        <>
          <Mountain size={14} aria-hidden="true" />
          <span>
            <strong>{formatMeters(shownHeight)}</strong> at pin
          </span>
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
      ? `3D terrain viewer. Loading ${placeName}.`
      : `3D terrain of ${placeName}, made from official Bavarian LiDAR heights. Drag or use arrow keys to turn, plus and minus to zoom, Enter reads the height at the center, and 0 resets the view. Tap the ground to read a height.`;

  const showStats = fresh && terrain != null;
  const showHint = !isMobileUi && showStats;

  return (
    <main
      className={`stage ${isMobileUi ? 'stage--mobile' : ''} ${showCompactControls ? 'stage--compact' : ''} ${
        status === 'error' ? 'is-error' : ''
      }`}
      aria-label="3D terrain viewer"
      aria-busy={status === 'loading'}
    >
      <div className="stage-sky" aria-hidden="true" />

      <div className="canvas-layer">
        <TerrainCanvas
          ref={canvasRef}
          terrain={terrain}
          style={style}
          exaggeration={EXAGGERATION[exag]}
          spin={spin}
          reserveRightPx={!isMobileUi && fullDock ? 264 : 0}
          resetSignal={resetSignal}
          probeLabelRef={probeTagRef}
          ariaLabel={canvasLabel}
          onProbe={onProbe}
          onOutsidePick={onOutsidePick}
          onUserInteract={onUserInteract}
          onAzimuth={setAzimuth}
          onToggleSpin={onToggleSpin}
          onRequestClearProbe={onRequestClearProbe}
          onRequestReset={onResetView}
        />

        <div
          ref={probeTagRef}
          className="probe-tag"
          role="status"
          aria-live="polite"
        >
          {probe && (
            <>
              <button
                type="button"
                className="probe-close"
                onClick={() => onProbe(null)}
                aria-label="Close height reading"
              >
                <X size={12} aria-hidden="true" />
              </button>
              <span className="probe-kicker">Height here</span>
              <strong>{formatMeters(probe.height)}</strong>
              <span className="probe-coords">{formatCoord(probe.lat, probe.lon)}</span>
            </>
          )}
        </div>
      </div>

      {isMobileUi ? (
        <>
          <div className="mobile-topbar">
            <div className="mobile-brand">
              <LogoMark size={27} />
              <span>Gipfelblick</span>
            </div>
            <div className="mobile-actions">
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
              {CATEGORY_META[placeCategory].label} · {placeRegion}
            </p>
            <Heading className="place-title">{placeName}</Heading>
            {placeLocalName && <p className="place-local-mobile">{placeLocalName}</p>}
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
              {CATEGORY_META[placeCategory].label} · {placeRegion}
            </p>
            <Heading className="place-title">{placeName}</Heading>
            {placeLocalName && <p className="place-local">{placeLocalName}</p>}
            <p className="place-desc">{placeDescription}</p>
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
                title={`${meta.label} — ${meta.blurb}`}
                onClick={() => onStyle(item)}
              >
                <StyleGlyph style={item} size={17} />
                <span>{meta.short}</span>
              </button>
            );
          })}
          <span className="quick-style__sep" aria-hidden="true" />
          <button
            type="button"
            className="quick-style__btn quick-style__btn--view"
            onClick={onOpenSettings}
            aria-label="Open view settings"
            title="Area, height strength and spin"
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
            area={area}
            exag={exag}
            spin={spin}
            onStyle={onStyle}
            onArea={onArea}
            onExag={onExag}
            onSpin={onSpin}
            onReset={onResetView}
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
              {style !== 'aerial' && style !== 'historic' && (
                <span
                  className="legend-bar"
                  style={{
                    background:
                      style === 'heights'
                        ? relativeHeightGradient()
                        : absoluteHeightGradient(terrain.heights.min, terrain.heights.max),
                  }}
                  aria-hidden="true"
                />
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

          {showHint && (
            <div className="stage-hint">
              <MousePointer2 size={14} aria-hidden="true" />
              <span>Drag to spin · Scroll to zoom · Tap the ground to read a height</span>
            </div>
          )}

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
        </div>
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
              <p>Fetching official heights for {placeName}.</p>
            </div>
          </div>
        </div>
      )}

      {status === 'error' && (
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
              You can also pick another place while you wait.
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
