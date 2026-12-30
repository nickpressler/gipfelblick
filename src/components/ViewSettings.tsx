import {
  Check,
  Download,
  Image as ImageIcon,
  Landmark,
  LoaderCircle,
  Palette,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  ScrollText,
} from 'lucide-react';
import type { AreaPreset, ExagPreset, SurfaceStyle } from '../types';
import {
  AREA_LABEL,
  AREA_SHORT,
  COLORS_META,
  EXAGGERATION,
  EXAG_SHORT,
  MONUMENTS_META,
  STYLE_META,
} from '../types';

const STYLES: SurfaceStyle[] = ['aerial', 'lidar', 'historic'];
const AREAS: AreaPreset[] = ['wide', 'balanced', 'close'];
const EXAGS: ExagPreset[] = ['natural', 'clear', 'bold'];

interface ViewSettingsProps {
  style: SurfaceStyle;
  colors: boolean;
  monuments: boolean;
  area: AreaPreset;
  exag: ExagPreset;
  spin: boolean;
  /** Area, height strength and spin only apply to the 3D view. */
  is3d?: boolean;
  areaDownloaded?: boolean;
  areaDownloading?: boolean;
  onStyle(style: SurfaceStyle): void;
  onColors(colors: boolean): void;
  onMonuments(monuments: boolean): void;
  onArea(area: AreaPreset): void;
  onExag(exag: ExagPreset): void;
  onSpin(spin: boolean): void;
  onReset(): void;
  onDownloadArea?(): void;
}

export function StyleGlyph({ style, size = 18 }: { style: SurfaceStyle; size?: number }) {
  if (style === 'aerial') return <ImageIcon size={size} aria-hidden="true" />;
  if (style === 'lidar') return <ScanLine size={size} aria-hidden="true" />;
  return <ScrollText size={size} aria-hidden="true" />;
}

export function ViewSettings({
  style,
  colors,
  monuments,
  area,
  exag,
  spin,
  is3d = true,
  areaDownloaded = false,
  areaDownloading = false,
  onStyle,
  onColors,
  onMonuments,
  onArea,
  onExag,
  onSpin,
  onReset,
  onDownloadArea,
}: ViewSettingsProps) {
  // In 3D the height colours own the land texture, so a surface can only change while they are off.
  const surfacesLocked = is3d && colors;

  return (
    <div className="view-settings">
      <section className="vs-section" aria-label="Surface">
        <h3 className="vs-label">Surface</h3>
        <div className="surface-list">
          {STYLES.map((item) => {
            const meta = STYLE_META[item];
            const selected = item === style;
            return (
              <button
                key={item}
                type="button"
                className={`surface-btn ${selected ? 'is-selected' : ''}`}
                aria-pressed={selected}
                disabled={surfacesLocked}
                title={
                  surfacesLocked
                    ? `${meta.label} — turn Height colours off to change the 3D surface`
                    : `${meta.label} — ${meta.blurb}`
                }
                onClick={() => onStyle(item)}
              >
                <span className="surface-btn__icon">
                  <StyleGlyph style={item} size={18} />
                </span>
                <span className="surface-btn__text">
                  <strong>{meta.label}</strong>
                  <small>{meta.blurb}</small>
                </span>
                {selected && <Check size={16} className="surface-btn__check" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        {surfacesLocked && (
          <p className="vs-note">Height colours are on. Switch them off to pick another 3D surface.</p>
        )}
      </section>

      <section className="vs-section" aria-label="Height colours">
        <h3 className="vs-label">Height colours</h3>
        <button
          type="button"
          className={`color-toggle ${colors ? 'is-on' : ''}`}
          role="switch"
          aria-checked={colors}
          title={`${COLORS_META.label} — ${COLORS_META.blurb}`}
          onClick={() => onColors(!colors)}
        >
          <span className="color-toggle__icon">
            <Palette size={18} aria-hidden="true" />
          </span>
          <span className="color-toggle__text">
            <strong>Height colours</strong>
            <small>{colors ? 'On — natural colours with contour lines' : 'Off — show the surface as it is'}</small>
          </span>
          <span className="color-toggle__switch" aria-hidden="true">
            <span />
          </span>
        </button>
        <p className="vs-note">
          The same natural colours everywhere, from green valleys to rock summits. On the 2D map
          they work over any surface; in 3D they use the LiDAR hillshade underneath. In 3D the
          colours cover the land, so switch them off to see the bare LiDAR relief and pick another
          surface. While you compare two maps, the colours are off.
        </p>
      </section>

      <section className="vs-section" aria-label="Monuments">
        <h3 className="vs-label">Monuments</h3>
        <button
          type="button"
          className={`color-toggle monument-toggle ${monuments ? 'is-on' : ''}`}
          role="switch"
          aria-checked={monuments}
          title={`${MONUMENTS_META.label} — ${MONUMENTS_META.blurb}`}
          onClick={() => onMonuments(!monuments)}
        >
          <span className="color-toggle__icon">
            <Landmark size={18} aria-hidden="true" />
          </span>
          <span className="color-toggle__text">
            <strong>{MONUMENTS_META.label}</strong>
            <small>
              {monuments ? 'On — official sites over every map' : 'Off — show maps without monument sites'}
            </small>
          </span>
          <span className="color-toggle__switch" aria-hidden="true">
            <span />
          </span>
        </button>
        <p className="vs-note">
          Shows official archaeological sites (Bodendenkmäler) and natural monuments (Naturdenkmäler)
          on every map: 2D, Compare and 3D, over any surface and Height colours.
        </p>
        <div className="monument-key" aria-label="Monument symbols">
          <span>
            <i className="monument-key__swatch monument-key__swatch--boden" aria-hidden="true" />
            Bodendenkmal: red area
          </span>
          <span>
            <i className="monument-key__swatch monument-key__swatch--natur" aria-hidden="true" />
            Naturdenkmal: yellow mark
          </span>
        </div>
      </section>

      {onDownloadArea && (
        <section className="vs-section" aria-label="Download this area">
          <h3 className="vs-label">Download this area</h3>
          <button
            type="button"
            className={`vs-action vs-action--wide ${areaDownloaded ? 'is-on' : ''}`}
            onClick={onDownloadArea}
            disabled={areaDownloading}
            title="Keep this map section on this device for faster loading and offline use"
          >
            {areaDownloading ? (
              <LoaderCircle size={15} className="spin" aria-hidden="true" />
            ) : areaDownloaded ? (
              <Check size={15} aria-hidden="true" />
            ) : (
              <Download size={15} aria-hidden="true" />
            )}
            <span>
              {areaDownloading
                ? 'Downloading area…'
                : areaDownloaded
                  ? `Downloaded · ${AREA_LABEL[area]}`
                  : `Download this area · ${AREA_LABEL[area]}`}
            </span>
          </button>
          <p className="vs-note">
            {areaDownloaded
              ? 'This map section is on this device. Its 2D map, height colours and 3D land open faster and work offline.'
              : 'Keeps the official heights and the map images (aerial, LiDAR, historical) of this section on this device. Its 2D map, height colours and 3D land open faster later and work offline.'}
          </p>
        </section>
      )}

      {!is3d && (
        <p className="vs-note vs-note--map">
          The 2D map follows your pan and zoom. Area size, height strength and spin apply when 3D is
          on.
        </p>
      )}

      {is3d && (
        <section className="vs-section" role="group" aria-label="Area shown">
          <h3 className="vs-label">Area shown</h3>
          <div className="segmented">
            {AREAS.map((item) => (
              <button
                key={item}
                type="button"
                className={`seg-btn ${item === area ? 'is-selected' : ''}`}
                aria-pressed={item === area}
                title={AREA_LABEL[item]}
                onClick={() => onArea(item)}
              >
                {AREA_SHORT[item]}
              </button>
            ))}
          </div>
          <p className="vs-note">{AREA_LABEL[area]} of Bavaria, around the place or the middle of the 2D map.</p>
        </section>
      )}

      {is3d && (
        <section className="vs-section" role="group" aria-label="Height strength">
          <h3 className="vs-label">Height strength</h3>
          <div className="segmented">
            {EXAGS.map((item) => (
              <button
                key={item}
                type="button"
                className={`seg-btn ${item === exag ? 'is-selected' : ''}`}
                aria-pressed={item === exag}
                title={`Heights ×${EXAGGERATION[item]}`}
                onClick={() => onExag(item)}
              >
                {EXAG_SHORT[item]}
              </button>
            ))}
          </div>
          <p className="vs-note">
            {exag === 'natural'
              ? 'Heights are shown at true scale.'
              : `Heights are stretched ×${EXAGGERATION[exag]} so slopes are easier to see.`}
          </p>
        </section>
      )}

      {is3d && (
        <div className="vs-actions">
          <button type="button" className="vs-action" onClick={onReset}>
            <RotateCcw size={15} aria-hidden="true" />
            <span>Reset view</span>
          </button>
          <button
            type="button"
            className={`vs-action ${spin ? 'is-on' : ''}`}
            aria-pressed={spin}
            onClick={() => onSpin(!spin)}
          >
            {spin ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            <span>{spin ? 'Pause spin' : 'Spin land'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
