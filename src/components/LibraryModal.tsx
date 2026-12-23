import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { Category, Place } from '../types';
import { CATEGORY_META, MAJOR_CATEGORIES, PLACES, placesInCategory } from '../data/places';
import { formatMeters } from '../lib/format';
import { CategoryIcon } from './CategoryIcon';
import { Modal, ModalClose } from './Modal';

type LibraryFilter = 'all' | Exclude<Category, 'pin'>;

interface LibraryModalProps {
  open: boolean;
  onClose(): void;
  place: Place;
  onSelect(place: Place): void;
}

const FILTERS: Array<{ id: LibraryFilter; label: string }> = [
  { id: 'all', label: 'All places' },
  ...MAJOR_CATEGORIES.map((category) => ({
    id: category as LibraryFilter,
    label: CATEGORY_META[category].plural,
  })),
];

export function LibraryModal({ open, onClose, place, onSelect }: LibraryModalProps) {
  const [filter, setFilter] = useState<LibraryFilter>('all');

  useEffect(() => {
    if (open) setFilter('all');
  }, [open]);

  const list = filter === 'all' ? PLACES : placesInCategory(filter);

  return (
    <Modal open={open} onClose={onClose} label="All places in Bavaria" size="lg">
      <ModalClose onClose={onClose} />
      <div className="modal-scroll">
        <p className="modal-eyebrow">The guide · {PLACES.length} places</p>
        <h2 className="modal-title">Where would you like to go?</h2>
        <p className="modal-lede">
          Hand-picked places across Bavaria. Pick one to lift it into 3D, or search for any town,
          mountain or lake above.
        </p>

        <div className="filter-chips filter-chips--modal" role="group" aria-label="Filter places by kind">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`filter-chip ${filter === item.id ? 'is-active' : ''}`}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
              {item.id === 'all' && <span className="filter-count">{PLACES.length}</span>}
            </button>
          ))}
        </div>

        <div className="library-grid">
          {list.map((item) => {
            const selected = item.id === place.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`library-card ${selected ? 'is-selected' : ''}`}
                aria-pressed={selected}
                onClick={() => onSelect(item)}
              >
                <span className="library-card__top">
                  <span className={`cat-tile tone-${item.category}`}>
                    <CategoryIcon category={item.category} size={19} />
                  </span>
                  <span className="library-card__cat">{CATEGORY_META[item.category].label}</span>
                  {selected && (
                    <span className="library-card__now">
                      <Check size={12} aria-hidden="true" /> Showing
                    </span>
                  )}
                </span>
                <strong className="library-card__name">{item.name}</strong>
                {item.localName && item.localName !== item.name && (
                  <span className="library-card__local">{item.localName}</span>
                )}
                <span className="library-card__desc">{item.description}</span>
                <span className="library-card__foot">
                  {item.region}
                  {item.knownHeight != null ? ` · ${formatMeters(item.knownHeight)}` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
