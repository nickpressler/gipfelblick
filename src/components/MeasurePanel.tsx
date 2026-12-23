import { BookmarkPlus, Link2, Ruler, Trash2, Undo2, X } from 'lucide-react';
import { paletteAtT } from '../lib/palette';
import {
  MAX_MEASURE_POINTS,
  climbStats,
  formatArea,
  formatDistance,
  pathLengthMeters,
  polygonAreaSquareMeters,
  type MeasureMode,
  type MeasurePoint,
  type MeasureProfile,
} from '../lib/measure';

interface MeasurePanelProps {
  mode: MeasureMode;
  points: MeasurePoint[];
  profile: MeasureProfile | null;
  profileLoading: boolean;
  /** Name of a saved or shared measurement, shown in the panel title. */
  name: string | null;
  onMode(mode: MeasureMode): void;
  onUndo(): void;
  onClear(): void;
  onSave(): void;
  onCopyLink(): void;
  onClose(): void;
}

const CHART_W = 300;
const CHART_H = 64;
const CHART_TOP = 6;
const CHART_BASE = 58;

function ProfileChart({ values }: { values: Array<number | null> }) {
  const stats = climbStats(values);
  if (!stats || values.length < 2) return null;
  const range = Math.max(stats.max - stats.min, 1);
  const step = CHART_W / (values.length - 1);
  const lines: string[] = [];
  const areas: string[] = [];
  let line = '';
  let area = '';
  let penDown = false;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) {
      if (penDown) {
        area += ' Z';
        lines.push(line);
        areas.push(area);
        line = '';
        area = '';
        penDown = false;
      }
      continue;
    }
    const x = (i * step).toFixed(1);
    const y = (CHART_BASE - ((v - stats.min) / range) * (CHART_BASE - CHART_TOP)).toFixed(1);
    if (!penDown) {
      line = `M${x},${y}`;
      area = `M${x},${CHART_BASE} L${x},${y}`;
      penDown = true;
    } else {
      line += ` L${x},${y}`;
      area += ` L${x},${y}`;
    }
    if (i === values.length - 1 || values[i + 1] == null) {
      area += ` L${x},${CHART_BASE} Z`;
      lines.push(line);
      areas.push(area);
      line = '';
      area = '';
      penDown = false;
    }
  }
  const gradientStops = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const [r, g, b] = paletteAtT(t);
    return <stop key={t} offset={t} stopColor={`rgb(${r}, ${g}, ${b})`} />;
  });
  return (
    <svg
      className="measure-chart"
      viewBox={`0 0 ${CHART_W} ${CHART_H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Height profile from ${Math.round(stats.min)} to ${Math.round(stats.max)} meters`}
    >
      <defs>
        <linearGradient id="measure-profile-fill" x1="0" y1="1" x2="0" y2="0">
          {gradientStops}
        </linearGradient>
      </defs>
      {areas.map((d, i) => (
        <path key={`a${i}`} d={d} fill="url(#measure-profile-fill)" fillOpacity="0.72" />
      ))}
      {lines.map((d, i) => (
        <path
          key={`l${i}`}
          d={d}
          fill="none"
          stroke="#13231c"
          strokeWidth="1.7"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

/**
 * Floating card for the measure tool: distance with climb and a height profile,
 * or the area and edge length of a drawn polygon.
 */
export function MeasurePanel({
  mode,
  points,
  profile,
  profileLoading,
  name,
  onMode,
  onUndo,
  onClear,
  onSave,
  onCopyLink,
  onClose,
}: MeasurePanelProps) {
  const count = points.length;
  const closed = mode === 'area' && count >= 3;
  const distance = pathLengthMeters(points, closed);
  const area = mode === 'area' ? polygonAreaSquareMeters(points) : 0;
  const stats = mode === 'distance' && profile ? climbStats(profile.values) : null;

  let hint = 'Tap the map to add the first point.';
  if (count >= MAX_MEASURE_POINTS) {
    hint = 'This is the most points a line can hold. Use Undo or Clear to change it.';
  } else if (mode === 'distance') {
    if (count === 1) hint = 'Tap the map to add the next point.';
    else if (count >= 2) hint = 'Tap the map to continue the line.';
  } else if (count === 1) {
    hint = 'Tap the map to add the corners of the area.';
  } else if (count === 2) {
    hint = 'Add one more corner to close the area.';
  } else if (count >= 3) {
    hint = 'Tap the map to add another corner.';
  }

  const climbText = (() => {
    if (mode !== 'distance' || count < 1) return null;
    if (profileLoading) return 'Reading heights…';
    if (count === 1) {
      // A single point measures a spot: show the official height of the ground there.
      if (!profile) return 'Reading heights…';
      if (!stats) return 'No official height here.';
      return `Ground here: ${Math.round(stats.min).toLocaleString('en-US')} m high`;
    }
    if (!stats) return profile ? 'No official heights along this line.' : null;
    const up = Math.round(stats.up).toLocaleString('en-US');
    const down = Math.round(stats.down).toLocaleString('en-US');
    const low = Math.round(stats.min).toLocaleString('en-US');
    const high = Math.round(stats.max).toLocaleString('en-US');
    return `Up ${up} m · Down ${down} m · ${low}–${high} m high`;
  })();

  return (
    <section className="measure-panel" aria-label="Measure">
      <header className="measure-head">
        <span className="measure-title" title={name ?? 'Measure'}>
          <Ruler size={14} aria-hidden="true" />
          <span className="measure-title__text">{name ?? 'Measure'}</span>
        </span>
        <div className="measure-tabs" role="group" aria-label="Measure distance or area">
          <button
            type="button"
            className={mode === 'distance' ? 'is-selected' : ''}
            aria-pressed={mode === 'distance'}
            onClick={() => onMode('distance')}
          >
            Distance
          </button>
          <button
            type="button"
            className={mode === 'area' ? 'is-selected' : ''}
            aria-pressed={mode === 'area'}
            onClick={() => onMode('area')}
          >
            Area
          </button>
        </div>
        <button type="button" className="measure-close" onClick={onClose} aria-label="Close measure" title="Close measure">
          <X size={15} aria-hidden="true" />
        </button>
      </header>

      {mode === 'distance' ? (
        <>
          <div className="measure-body">
            <div className="measure-result">
              <strong className="measure-big">{count >= 2 ? formatDistance(distance) : '0 m'}</strong>
              {climbText && <span className="measure-sub">{climbText}</span>}
            </div>
            {count >= 2 && stats && !profileLoading && profile && (
              <div className="measure-chart-wrap">
                <ProfileChart values={profile.values} />
                <div className="measure-chart-labels">
                  <span>{Math.round(stats.min).toLocaleString('en-US')} m</span>
                  <span>{Math.round(stats.max).toLocaleString('en-US')} m</span>
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="measure-body">
          <div className="measure-result">
            <strong className="measure-big">{count >= 3 ? formatArea(area) : '—'}</strong>
            {count >= 3 && <span className="measure-sub">Edge {formatDistance(distance)}</span>}
          </div>
        </div>
      )}

      <footer className="measure-foot">
        <span className="measure-hint">{hint}</span>
        <div className="measure-actions">
          <button type="button" className="measure-act" onClick={onUndo} disabled={count === 0} aria-label="Remove last point">
            <Undo2 size={13} aria-hidden="true" />
            <span>Undo</span>
          </button>
          <button type="button" className="measure-act" onClick={onClear} disabled={count === 0} aria-label="Clear all points">
            <Trash2 size={13} aria-hidden="true" />
            <span>Clear</span>
          </button>
          <button
            type="button"
            className="measure-act measure-act--end"
            onClick={onCopyLink}
            disabled={count === 0}
            aria-label="Copy a link to this measurement"
            title="Copy a link that reopens the map with this measurement"
          >
            <Link2 size={13} aria-hidden="true" />
            <span>Link</span>
          </button>
          <button
            type="button"
            className="measure-act measure-act--save"
            onClick={onSave}
            disabled={count === 0}
            aria-label="Save this measurement"
            title="Save this measurement in a project"
          >
            <BookmarkPlus size={13} aria-hidden="true" />
            <span>Save</span>
          </button>
        </div>
      </footer>
    </section>
  );
}
