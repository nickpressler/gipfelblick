import { useState } from 'react';
import {
  ArrowRight,
  Box,
  Check,
  ChevronRight,
  Columns2,
  FolderHeart,
  List,
  LocateFixed,
  LoaderCircle,
  Map as MapIcon,
  MapPin,
  Ruler,
} from 'lucide-react';
import type { Category, Place } from '../types';
import {
  CATEGORY_META,
  MAJOR_CATEGORIES,
  PLACES,
  placesInCategory,
} from '../data/places';
import { formatMeters } from '../lib/format';
import { artifactKind, itemSummary, type Project, type ProjectItem } from '../lib/projects';
import { CategoryIcon } from './CategoryIcon';
import { LocatorMap } from './LocatorMap';
import { LogoMark } from './Logo';
import { SearchBox } from './SearchBox';

interface SidebarProps {
  isMobileUi: boolean;
  place: Place;
  locating: boolean;
  projects: Project[];
  onSelectPlace(place: Place): void;
  onOpenLibrary(): void;
  onOpenData(): void;
  onNearMe(): void;
  onMapPick(lat: number, lon: number): void;
  onOpenProjects(): void;
  onOpenItem(item: ProjectItem): void;
}

type MobileTab = 'places' | 'map';
type MobileFilter = 'all' | Exclude<Category, 'pin'>;

const MOBILE_FILTERS: Array<{ id: MobileFilter; label: string }> = [
  { id: 'all', label: 'All' },
  ...MAJOR_CATEGORIES.map((category) => ({
    id: category as MobileFilter,
    label: CATEGORY_META[category].plural,
  })),
];

function quickActions(locating: boolean, onNearMe: () => void) {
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
    </div>
  );
}

function projectsButton(savedCount: number, onOpenProjects: () => void) {
  return (
    <button
      type="button"
      className="projects-btn"
      onClick={onOpenProjects}
      aria-label="Open projects: saved artifacts"
      title="Projects and saved artifacts"
    >
      <span className="projects-btn__icon" aria-hidden="true">
        <FolderHeart size={17} />
      </span>
      <span className="projects-btn__text">
        <strong>Projects</strong>
        <small>
          {savedCount === 0
            ? 'Save locations, measurements and comparisons'
            : savedCount === 1
              ? '1 artifact'
              : `${savedCount} artifacts`}
        </small>
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

function ArtifactIcon({ item }: { item: ProjectItem }) {
  const kind = artifactKind(item);
  if (kind === 'measure') return <Ruler size={14} aria-hidden="true" />;
  if (kind === 'compare') return <Columns2 size={14} aria-hidden="true" />;
  if (item.view.view3d) return <Box size={14} aria-hidden="true" />;
  return <MapPin size={14} aria-hidden="true" />;
}

function ArtifactOverview({
  projects,
  onOpenItem,
  onOpenProjects,
}: {
  projects: Project[];
  onOpenItem(item: ProjectItem): void;
  onOpenProjects(): void;
}) {
  const savedCount = projects.reduce((sum, project) => sum + project.items.length, 0);
  const withItems = projects.filter((project) => project.items.length > 0);
  return (
    <section className="artifacts-section" aria-label="Projects and artifacts">
      <div className="section-heading">
        <h2>Artifacts</h2>
        <button type="button" className="text-link" onClick={onOpenProjects}>
          Open projects
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
      {withItems.length === 0 ? (
        <p className="artifacts-empty">
          Your saved locations, measurements and map comparisons show here. Save one from the map or
          from Projects.
        </p>
      ) : (
        <div className="artifacts-list">
          {withItems.map((project) => (
            <div key={project.id} className="artifact-group">
              <p className="artifact-group__name">
                <FolderHeart size={13} aria-hidden="true" />
                <span>{project.name}</span>
              </p>
              <ul>
                {project.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="artifact-row"
                      onClick={() => onOpenItem(item)}
                      aria-label={`Open ${item.name}`}
                      title={`${item.name} — ${itemSummary(item)}`}
                    >
                      <span
                        className={`artifact-row__icon ${
                          artifactKind(item) === 'measure' ? 'artifact-row__icon--measure' : ''
                        }`}
                        aria-hidden="true"
                      >
                        <ArtifactIcon item={item} />
                      </span>
                      <span className="artifact-row__text">
                        <strong>{item.name}</strong>
                        <small>{itemSummary(item)}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {projectsButton(savedCount, onOpenProjects)}
    </section>
  );
}

function mobileListFor(filter: MobileFilter): Place[] {
  if (filter === 'all') return PLACES;
  return placesInCategory(filter);
}

export function Sidebar({
  isMobileUi,
  place,
  locating,
  projects,
  onSelectPlace,
  onOpenLibrary,
  onOpenData,
  onNearMe,
  onMapPick,
  onOpenProjects,
  onOpenItem,
}: SidebarProps) {
  const [mobileTab, setMobileTab] = useState<MobileTab>('places');
  const [mobileFilter, setMobileFilter] = useState<MobileFilter>('all');
  const savedCount = projects.reduce((sum, project) => sum + project.items.length, 0);

  if (isMobileUi) {
    const list = mobileListFor(mobileFilter);

    return (
      <aside className="sidebar sidebar--mobile" aria-label="Places and map">
        <div className="sheet-handle" aria-hidden="true" />
        <div className="mobile-top">
          <SearchBox onSelect={onSelectPlace} />
          {quickActions(locating, onNearMe)}
          {projectsButton(savedCount, onOpenProjects)}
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
              <p className="map-help">Tap anywhere in Bavaria to select a spot and open its details.</p>
              <LocatorMap variant="mobile" onPick={onMapPick} />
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
      {quickActions(locating, onNearMe)}
      <div>
        <button type="button" className="text-link" onClick={onOpenLibrary}>
          All {PLACES.length} places
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>

      <ArtifactOverview projects={projects} onOpenItem={onOpenItem} onOpenProjects={onOpenProjects} />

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
