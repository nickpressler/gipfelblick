import { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Dices,
  FolderHeart,
  List,
  LocateFixed,
  LoaderCircle,
  Map as MapIcon,
  MousePointerClick,
  X,
} from 'lucide-react';
import type { Category, Place } from '../types';
import {
  CATEGORY_META,
  FEATURED_PLACES,
  MAJOR_CATEGORIES,
  PLACES,
  placesInCategory,
} from '../data/places';
import { formatMeters } from '../lib/format';
import { CategoryIcon } from './CategoryIcon';
import { LocatorMap } from './LocatorMap';
import { LogoMark } from './Logo';
import { SearchBox } from './SearchBox';

interface SidebarProps {
  isMobileUi: boolean;
  place: Place;
  locating: boolean;
  onSelectPlace(place: Place): void;
  onOpenLibrary(): void;
  onOpenData(): void;
  onNearMe(): void;
  onSurprise(): void;
  onMapPick(lat: number, lon: number): void;
  savedCount: number;
  onOpenProjects(): void;
}

type MobileTab = 'places' | 'map';
type MobileFilter = 'start' | 'all' | Exclude<Category, 'pin'>;

const MOBILE_FILTERS: Array<{ id: MobileFilter; label: string }> = [
  { id: 'start', label: 'Start here' },
  { id: 'all', label: 'All' },
  ...MAJOR_CATEGORIES.map((category) => ({
    id: category as MobileFilter,
    label: CATEGORY_META[category].plural,
  })),
];

function quickActions(locating: boolean, onNearMe: () => void, onSurprise: () => void) {
  return (
    <div className="quick-row">
      <button
        type="button"
        className="quick-btn quick-btn--locate"
        onClick={onNearMe}
        disabled={locating}
        aria-label="Show my current location"
      >
        {locating ? (
          <LoaderCircle size={17} className="spin" aria-hidden="true" />
        ) : (
          <LocateFixed size={17} aria-hidden="true" />
        )}
        <span>{locating ? 'Finding you…' : 'Near me'}</span>
      </button>
      <button type="button" className="quick-btn" onClick={onSurprise} aria-label="Take me to a random place">
        <Dices size={17} aria-hidden="true" />
        <span>Surprise me</span>
      </button>
    </div>
  );
}

function projectsButton(savedCount: number, onOpenProjects: () => void) {
  return (
    <button
      type="button"
      className="projects-btn"
      onClick={onOpenProjects}
      aria-label="Open projects: saved places and measurements"
      title="Saved places and measurements"
    >
      <span className="projects-btn__icon" aria-hidden="true">
        <FolderHeart size={17} />
      </span>
      <span className="projects-btn__text">
        <strong>Projects</strong>
        <small>
          {savedCount === 0
            ? 'Save places and measurements'
            : savedCount === 1
              ? '1 saved item'
              : `${savedCount} saved items`}
        </small>
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

function mobileListFor(filter: MobileFilter): Place[] {
  if (filter === 'start') return FEATURED_PLACES;
  if (filter === 'all') return PLACES;
  return placesInCategory(filter);
}

export function Sidebar({
  isMobileUi,
  place,
  locating,
  onSelectPlace,
  onOpenLibrary,
  onOpenData,
  onNearMe,
  onSurprise,
  onMapPick,
  savedCount,
  onOpenProjects,
}: SidebarProps) {
  const [mobileTab, setMobileTab] = useState<MobileTab>('places');
  const [mobileFilter, setMobileFilter] = useState<MobileFilter>('start');
  const [tipOpen, setTipOpen] = useState(true);

  if (isMobileUi) {
    const list = mobileListFor(mobileFilter);

    return (
      <aside className="sidebar sidebar--mobile" aria-label="Places and map">
        <div className="sheet-handle" aria-hidden="true" />
        <div className="mobile-top">
          <SearchBox onSelect={onSelectPlace} />
          {quickActions(locating, onNearMe, onSurprise)}
          {projectsButton(savedCount, onOpenProjects)}
          {tipOpen && mobileTab === 'places' && (
            <div className="mobile-tip">
              <MousePointerClick size={16} aria-hidden="true" />
              <span>Tap the map to read a height. Switch 3D on to tilt and spin the land.</span>
              <button type="button" onClick={() => setTipOpen(false)} aria-label="Hide tip">
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          <div className="mobile-tabs" role="tablist" aria-label="Browse places or pick on the map">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'places'}
              className={mobileTab === 'places' ? 'is-active' : ''}
              onClick={() => setMobileTab('places')}
            >
              <List size={16} aria-hidden="true" />
              Places
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'map'}
              className={mobileTab === 'map' ? 'is-active' : ''}
              onClick={() => setMobileTab('map')}
            >
              <MapIcon size={16} aria-hidden="true" />
              Pick on map
            </button>
          </div>
        </div>

        <div className="mobile-scroll">
          {mobileTab === 'places' ? (
            <>
              <div className="filter-chips" role="group" aria-label="Filter places">
                {MOBILE_FILTERS.map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    className={`filter-chip ${mobileFilter === filter.id ? 'is-active' : ''}`}
                    aria-pressed={mobileFilter === filter.id}
                    onClick={() => setMobileFilter(filter.id)}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
              <ul className="mobile-place-list">
                {list.map((item) => {
                  const selected = item.id === place.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={`mobile-place ${selected ? 'is-selected' : ''}`}
                        aria-pressed={selected}
                        onClick={() => onSelectPlace(item)}
                      >
                        <span className={`cat-tile tone-${item.category}`}>
                          <CategoryIcon category={item.category} size={19} />
                        </span>
                        <span className="mobile-place__text">
                          <strong>{item.name}</strong>
                          <small>
                            {item.localName && item.localName !== item.name ? `${item.localName} · ` : ''}
                            {item.region}
                          </small>
                        </span>
                        {item.knownHeight != null && (
                          <span className="mobile-place__height">{formatMeters(item.knownHeight)}</span>
                        )}
                        {selected && (
                          <span className="mobile-place__check" aria-label="Selected">
                            <Check size={15} aria-hidden="true" />
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <div className="mobile-map-panel">
              <p className="map-help">Tap anywhere in Bavaria to move the pin there.</p>
              <LocatorMap place={place} variant="mobile" onPick={onMapPick} />
            </div>
          )}
        </div>

        <footer className="sidebar-footer sidebar-footer--mobile">
          <button type="button" className="credit-line" onClick={onOpenData}>
            <span className="credit-dot" aria-hidden="true" />
            <span>Official data: Bayerische Vermessungsverwaltung · CC BY 4.0 · Data changed</span>
          </button>
        </footer>
      </aside>
    );
  }

  return (
    <aside className="sidebar sidebar--desktop" aria-label="Places and map">
      <header className="brand">
        <LogoMark size={44} />
        <div className="brand__text">
          <span className="brand__name">Gipfelblick</span>
          <span className="brand__sub">LiDAR Explorer · Bavaria</span>
        </div>
      </header>

      <section className="hero">
        <p className="eyebrow">
          <span className="eyebrow__dot" aria-hidden="true" />
          Official laser data · Live
        </p>
        <h1>
          Bavaria, <em>up close.</em>
        </h1>
        <p className="hero__lede">
          Pick a place, zoom across the map, switch 3D on when you like, and read the ground&rsquo;s
          height — all from official scans of Bavaria.
        </p>
      </section>

      <SearchBox onSelect={onSelectPlace} />
      {quickActions(locating, onNearMe, onSurprise)}
      {projectsButton(savedCount, onOpenProjects)}

      <section className="start-section">
        <div className="section-heading">
          <h2>Start here</h2>
          <button type="button" className="text-link" onClick={onOpenLibrary}>
            All {PLACES.length} places
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="featured-grid">
          {FEATURED_PLACES.slice(0, 4).map((item) => {
            const selected = item.id === place.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`feature-card ${selected ? 'is-selected' : ''}`}
                aria-pressed={selected}
                onClick={() => onSelectPlace(item)}
              >
                <span className={`cat-tile tone-${item.category}`}>
                  <CategoryIcon category={item.category} size={19} />
                </span>
                <span className="feature-card__text">
                  <strong>{item.name}</strong>
                  <small>
                    {CATEGORY_META[item.category].label}
                    {item.knownHeight != null ? ` · ${formatMeters(item.knownHeight)}` : ''}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="map-section">
        <div className="section-heading">
          <h2>Or tap the map</h2>
          <span className="section-note">
            Any spot in Bavaria
            <ChevronDown size={13} aria-hidden="true" />
          </span>
        </div>
        <LocatorMap place={place} variant="mini" onPick={onMapPick} />
      </section>

      <footer className="sidebar-footer">
        <button type="button" className="credit-line" onClick={onOpenData}>
          <span className="credit-dot" aria-hidden="true" />
          <span>Official data: Bayerische Vermessungsverwaltung · CC BY 4.0 · Data changed</span>
        </button>
        <p className="credit-sub">
          Independent viewer · Data: Bavarian Surveying Administration · Search &amp; summits: OpenStreetMap
        </p>
      </footer>
    </aside>
  );
}
