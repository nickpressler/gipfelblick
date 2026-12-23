import type { AppMode, AreaPreset, ExagPreset, SurfaceStyle } from '../types';
import { Modal, ModalClose } from './Modal';
import { ViewSettings } from './ViewSettings';

interface SettingsModalProps {
  open: boolean;
  onClose(): void;
  style: SurfaceStyle;
  area: AreaPreset;
  exag: ExagPreset;
  spin: boolean;
  is3d: boolean;
  mode: AppMode;
  onStyle(style: SurfaceStyle): void;
  onArea(area: AreaPreset): void;
  onExag(exag: ExagPreset): void;
  onSpin(spin: boolean): void;
  onReset(): void;
}

export function SettingsModal({
  open,
  onClose,
  style,
  area,
  exag,
  spin,
  is3d,
  mode,
  onStyle,
  onArea,
  onExag,
  onSpin,
  onReset,
}: SettingsModalProps) {
  return (
    <Modal open={open} onClose={onClose} label="View settings" size="sm">
      <ModalClose onClose={onClose} />
      <div className="modal-scroll modal-scroll--settings">
        <p className="modal-eyebrow">Make it yours</p>
        <h2 className="modal-title modal-title--small">View settings</h2>
        <p className="modal-lede modal-lede--small">
          Choose what the land looks like. When 3D is on, you can also set how much of it you see
          and how strongly its heights stand out.
        </p>
        <ViewSettings
          style={style}
          area={area}
          exag={exag}
          spin={spin}
          is3d={is3d}
          mode={mode}
          onStyle={onStyle}
          onArea={onArea}
          onExag={onExag}
          onSpin={onSpin}
          onReset={onReset}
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
