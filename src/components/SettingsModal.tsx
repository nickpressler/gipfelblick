import type { AreaPreset, ExagPreset, SurfaceStyle } from '../types';
import { Modal, ModalClose } from './Modal';
import { ViewSettings } from './ViewSettings';

interface SettingsModalProps {
  open: boolean;
  onClose(): void;
  style: SurfaceStyle;
  colors: boolean;
  monuments: boolean;
  area: AreaPreset;
  exag: ExagPreset;
  spin: boolean;
  is3d: boolean;
  areaDownloaded: boolean;
  areaDownloading: boolean;
  onStyle(style: SurfaceStyle): void;
  onColors(colors: boolean): void;
  onMonuments(monuments: boolean): void;
  onArea(area: AreaPreset): void;
  onExag(exag: ExagPreset): void;
  onSpin(spin: boolean): void;
  onReset(): void;
  onDownloadArea(): void;
}

export function SettingsModal({
  open,
  onClose,
  style,
  colors,
  monuments,
  area,
  exag,
  spin,
  is3d,
  areaDownloaded,
  areaDownloading,
  onStyle,
  onColors,
  onMonuments,
  onArea,
  onExag,
  onSpin,
  onReset,
  onDownloadArea,
}: SettingsModalProps) {
  return (
    <Modal open={open} onClose={onClose} label="View settings" size="sm">
      <ModalClose onClose={onClose} />
      <div className="modal-scroll modal-scroll--settings">
        <p className="modal-eyebrow">Make it yours</p>
        <h2 className="modal-title modal-title--small">View settings</h2>
        <p className="modal-lede modal-lede--small">
          Choose what the land looks like. Turn the height colours on or off over any surface on the
          map, and on the 3D land. Turn Monuments on to see official Bodendenkmäler and
          Naturdenkmäler over every map. When 3D is on, you can also set how much of it you see and
          how strongly its heights stand out. Download the area to keep it on this device.
        </p>
        <ViewSettings
          style={style}
          colors={colors}
          monuments={monuments}
          area={area}
          exag={exag}
          spin={spin}
          is3d={is3d}
          areaDownloaded={areaDownloaded}
          areaDownloading={areaDownloading}
          onStyle={onStyle}
          onColors={onColors}
          onMonuments={onMonuments}
          onArea={onArea}
          onExag={onExag}
          onSpin={onSpin}
          onReset={onReset}
          onDownloadArea={onDownloadArea}
        />
        <div className="modal-actions">
          <button type="button" className="btn-primary btn-wide" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
