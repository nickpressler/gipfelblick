import { Landmark, LoaderCircle, MapPin, Mountain, X } from 'lucide-react';
import type { MonumentInfo, SpotReport } from '../types';
import { formatCoord, formatMeters } from '../lib/format';
import { lonLatToUtm32 } from '../lib/geo';

interface SpotCardProps {
  report: SpotReport;
  variant: 'pin' | 'probe' | 'centre';
  onClose?: () => void;
  /** The 2D pin card can hand the spot over to the main place pin. */
  onUse?: () => void;
}

function isAreaNaturdenkmal(item: MonumentInfo): boolean {
  if (item.areaHa) return true;
  return /polygon|fl(ä|ae)ch/i.test(item.shape ?? '');
}

function SpotMonument({ item }: { item: MonumentInfo }) {
  const nature = item.kind === 'naturdenkmal';
  const area = nature && isAreaNaturdenkmal(item);
  const badge = nature ? (area ? 'Naturdenkmal · area' : 'Naturdenkmal · point') : 'Bodendenkmal';
  const meta: string[] = [];
  if (nature) {
    if (item.id) meta.push(`ID: ${item.id}`);
    if (item.status) meta.push(`Schutzstatus: ${item.status}`);
    if (item.areaHa) meta.push(`Fläche: ${item.areaHa.replace(',', '.')} ha`);
  } else {
    if (item.id) meta.push(`Aktennummer: ${item.id}`);
    if (item.status) meta.push(`Verfahrensstand: ${item.status}`);
  }
  return (
    <li className={`spot-monument spot-monument--${item.kind}`}>
      <div className="spot-monument__top">
        <span className={`spot-monument__badge spot-monument__badge--${nature ? 'natur' : 'boden'}`}>
          {badge}
        </span>
      </div>
      {item.name && <p className="spot-monument__name">{item.name}</p>}
      {item.description && <p className="spot-monument__desc">{item.description}</p>}
      {meta.length > 0 && (
        <p className="spot-monument__meta">
          {meta.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </p>
      )}
    </li>
  );
}

/**
 * The info menu for a spot: official height, coordinates, nearest place and, when Monuments
 * is on and the spot lies on a protected site, the official Boden- or Naturdenkmal text.
 */
export function SpotCard({ report, variant, onClose, onUse }: SpotCardProps) {
  const title = variant === 'centre' ? 'Centre target' : 'Spot details';
  const utm = lonLatToUtm32(report.lon, report.lat);
  const placeLabel = report.placeName
    ? `${report.placeName}${report.county && report.county !== report.placeName ? ` · ${report.county}` : ''}`
    : null;
  const showMonuments = report.monumentsStatus !== 'off';
  const hasMonuments = report.monuments.length > 0;
  const hasBoden = report.monuments.some((item) => item.kind === 'bodendenkmal');
  const hasNatur = report.monuments.some((item) => item.kind === 'naturdenkmal');

  return (
    <div
      className={`spot-card spot-card--${variant}`}
      role="group"
      aria-label={title}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <div className="spot-card__head">
        <span className="spot-card__kicker">{title}</span>
        {onClose && (
          <button type="button" className="spot-card__close" onClick={onClose} aria-label="Close spot details">
            <X size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="spot-card__height">
        {report.heightStatus === 'ready' ? (
          <>
            <Mountain size={15} aria-hidden="true" />
            <strong>{formatMeters(report.height)}</strong>
            <span className="spot-card__height-label">official height</span>
          </>
        ) : report.heightStatus === 'loading' ? (
          <span className="spot-card__pending">
            <LoaderCircle size={14} className="spin" aria-hidden="true" />
            Reading height…
          </span>
        ) : report.heightStatus === 'none' ? (
          <span className="spot-card__pending">No official height here</span>
        ) : (
          <span className="spot-card__pending">Height unavailable now</span>
        )}
      </div>

      <div className="spot-card__facts">
        <p className="spot-card__fact spot-card__coords">{formatCoord(report.lat, report.lon)}</p>
        <p className="spot-card__fact spot-card__utm">
          UTM 32N · {Math.round(utm.e).toLocaleString('en-US')} E · {Math.round(utm.n).toLocaleString('en-US')} N
        </p>
        <p className="spot-card__fact spot-card__place">
          <MapPin size={12} aria-hidden="true" />
          {report.placeStatus === 'loading' ? (
            <span className="spot-card__muted">Finding the nearest place…</span>
          ) : placeLabel ? (
            <span>{placeLabel}</span>
          ) : (
            <span className="spot-card__muted">No place name found</span>
          )}
        </p>
      </div>

      {showMonuments && (
        <div className="spot-card__monuments">
          {report.monumentsStatus === 'loading' ? (
            <p className="spot-card__monument-note">
              <LoaderCircle size={13} className="spin" aria-hidden="true" />
              Checking monument data…
            </p>
          ) : report.monumentsStatus === 'error' ? (
            <p className="spot-card__monument-note">Monument details are not available now.</p>
          ) : hasMonuments ? (
            <>
              <ul className="spot-monument-list">
                {report.monuments.map((item, index) => (
                  <SpotMonument key={`${item.kind}-${item.id ?? item.name ?? index}-${index}`} item={item} />
                ))}
              </ul>
              <p className="spot-card__source">
                <Landmark size={10} aria-hidden="true" />
                {hasBoden && hasNatur
                  ? 'Bodendenkmäler © BLfD · Naturdenkmäler © LfU Bayern'
                  : hasBoden
                    ? 'Bodendenkmäler © BLfD'
                    : 'Naturdenkmäler © LfU Bayern'}
              </p>
            </>
          ) : (
            <p className="spot-card__monument-note spot-card__monument-note--empty">No monument at this spot.</p>
          )}
        </div>
      )}

      {variant === 'pin' && onUse && (
        <button type="button" className="spot-card__use" onClick={onUse}>
          <MapPin size={13} aria-hidden="true" />
          <span>Make this the place</span>
        </button>
      )}
    </div>
  );
}
