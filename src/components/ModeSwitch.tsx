import { Compass, Landmark, Mountain } from 'lucide-react';
import type { AppMode } from '../types';
import { APP_MODES, MODE_META } from '../types';

const ICONS: Record<AppMode, typeof Compass> = {
  explore: Compass,
  relic: Landmark,
  hiking: Mountain,
};

interface ModeSwitchProps {
  mode: AppMode;
  onChange(mode: AppMode): void;
}

/** Explore / Relic hunting / Hiking mode picker, shared by desktop and mobile. */
export function ModeSwitch({ mode, onChange }: ModeSwitchProps) {
  return (
    <div className="seg-pill mode-switch" role="group" aria-label="Mode">
      {APP_MODES.map((item) => {
        const Icon = ICONS[item];
        const meta = MODE_META[item];
        const selected = item === mode;
        return (
          <button
            key={item}
            type="button"
            className={selected ? 'is-selected' : ''}
            aria-pressed={selected}
            aria-label={`${meta.label} mode`}
            title={`${meta.label} — ${meta.blurb}`}
            onClick={() => onChange(item)}
          >
            <Icon size={14} aria-hidden="true" />
            <span>{meta.short}</span>
          </button>
        );
      })}
    </div>
  );
}
