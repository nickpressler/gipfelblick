import type { AreaPreset, Category, CompareState, ExagPreset, Place, PlaceSource, SurfaceStyle } from '../types';
import { STYLE_META } from '../types';
import {
  formatArea,
  formatDistance,
  pathLengthMeters,
  polygonAreaSquareMeters,
  type MeasureGeometry,
  type MeasurePoint,
} from './measure';

export interface MapViewport {
  lat: number;
  lon: number;
  zoom: number;
}

/** Everything needed to reopen a place the way it looked when it was saved. */
export interface SavedViewState {
  place: Place;
  style: SurfaceStyle;
  colors: boolean;
  /** True when the monument layer (Bodendenkmäler and Naturdenkmäler) is on. */
  monuments?: boolean;
  area: AreaPreset;
  exag: ExagPreset;
  view3d: boolean;
  viewport?: MapViewport;
  /** Set when the artifact is a side-by-side comparison of two map surfaces. */
  compare?: CompareState;
}

/** What an artifact is: a saved location, a measurement, or a map comparison. */
export type ArtifactKind = 'location' | 'measure' | 'compare';

export function artifactKind(item: ProjectItem): ArtifactKind {
  if (item.measure) return 'measure';
  if (item.view.compare) return 'compare';
  return 'location';
}

export interface ProjectItem {
  id: string;
  name: string;
  createdAt: number;
  view: SavedViewState;
  /** Set when the item is a saved measurement. */
  measure?: MeasureGeometry;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  items: ProjectItem[];
}

/** Where a new item goes: an existing project, or a new project with this name. */
export type ProjectTarget = { projectId: string } | { newProjectName: string };

const STORAGE_KEY = 'gb_projects_v1';
const LAST_PROJECT_KEY = 'gb_last_project';
export const MAX_PROJECTS = 40;
export const MAX_ITEMS = 100;
export const MAX_NAME_LENGTH = 60;
export const DEFAULT_PROJECT_NAME = 'My project';

const STYLE_VALUES: SurfaceStyle[] = ['aerial', 'lidar', 'historic'];
const AREA_VALUES: AreaPreset[] = ['wide', 'balanced', 'close'];
const EXAG_VALUES: ExagPreset[] = ['natural', 'clear', 'bold'];
const CATEGORY_VALUES: Category[] = ['mountain', 'lake', 'town', 'nature', 'pin'];
const SOURCE_VALUES: PlaceSource[] = ['curated', 'search', 'map', 'geolocation', 'url', 'summit'];

export function newId(prefix: string): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

export function sanitizeName(value: string, fallback: string): string {
  const clean = value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
  return clean || fallback;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isIn<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

function parsePoint(raw: unknown): MeasurePoint | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (!isNumber(p.lat) || !isNumber(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return null;
  return { lat: p.lat, lon: p.lon };
}

function parsePlace(raw: unknown): Place | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== 'string' || typeof p.name !== 'string') return null;
  // The device location is never saved, so skip any entry that carries it.
  if (p.id === 'your-location' || p.source === 'geolocation') return null;
  if (!isNumber(p.lat) || !isNumber(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return null;
  const place: Place = {
    id: p.id.slice(0, 120),
    name: p.name.slice(0, 120) || 'Saved place',
    lat: p.lat,
    lon: p.lon,
    category: isIn(p.category, CATEGORY_VALUES) ? p.category : 'pin',
    region: typeof p.region === 'string' ? p.region.slice(0, 80) : 'Bavaria',
    description: typeof p.description === 'string' ? p.description.slice(0, 240) : '',
  };
  if (isIn(p.source, SOURCE_VALUES)) place.source = p.source;
  if (isNumber(p.knownHeight)) place.knownHeight = p.knownHeight;
  if (isNumber(p.offsetE)) place.offsetE = p.offsetE;
  if (isNumber(p.offsetN)) place.offsetN = p.offsetN;
  if (typeof p.localName === 'string') place.localName = p.localName.slice(0, 120);
  return place;
}

function parseViewport(raw: unknown): MapViewport | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  if (!isNumber(v.lat) || !isNumber(v.lon) || !isNumber(v.zoom)) return undefined;
  if (Math.abs(v.lat) > 90 || Math.abs(v.lon) > 180 || v.zoom < 4 || v.zoom > 20) return undefined;
  return { lat: v.lat, lon: v.lon, zoom: v.zoom };
}

function parseCompare(raw: unknown): CompareState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const c = raw as Record<string, unknown>;
  if (!isIn(c.left, STYLE_VALUES) || !isIn(c.right, STYLE_VALUES)) return undefined;
  return { left: c.left, right: c.right };
}

function parseView(raw: unknown): SavedViewState | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const place = parsePlace(v.place);
  if (!place) return null;
  if (!isIn(v.style, STYLE_VALUES) || !isIn(v.area, AREA_VALUES) || !isIn(v.exag, EXAG_VALUES)) {
    return null;
  }
  if (typeof v.colors !== 'boolean' || typeof v.view3d !== 'boolean') return null;
  const view: SavedViewState = {
    place,
    style: v.style,
    colors: v.colors,
    area: v.area,
    exag: v.exag,
    view3d: v.view3d,
  };
  if (typeof v.monuments === 'boolean') view.monuments = v.monuments;
  const viewport = parseViewport(v.viewport);
  if (viewport) view.viewport = viewport;
  const compare = parseCompare(v.compare);
  if (compare) {
    view.compare = compare;
    view.view3d = false;
  }
  return view;
}

function parseMeasure(raw: unknown): MeasureGeometry | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const m = raw as Record<string, unknown>;
  if (m.mode !== 'distance' && m.mode !== 'area') return undefined;
  if (!Array.isArray(m.points) || m.points.length === 0) return undefined;
  const points: MeasurePoint[] = [];
  for (const item of m.points.slice(0, 80)) {
    const point = parsePoint(item);
    if (!point) return undefined;
    points.push(point);
  }
  return { mode: m.mode, points };
}

function parseItem(raw: unknown): ProjectItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string') return null;
  const view = parseView(r.view);
  if (!view) return null;
  const item: ProjectItem = {
    id: r.id.slice(0, 80),
    name: r.name.slice(0, MAX_NAME_LENGTH) || 'Saved item',
    createdAt: isNumber(r.createdAt) ? r.createdAt : Date.now(),
    view,
  };
  const measure = parseMeasure(r.measure);
  if (measure) item.measure = measure;
  return item;
}

/** Read saved projects from this browser. Bad or old entries are skipped. */
export function loadProjects(): Project[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  try {
    const data = JSON.parse(raw) as unknown;
    if (!Array.isArray(data)) return [];
    const projects: Project[] = [];
    for (const entry of data.slice(0, MAX_PROJECTS)) {
      if (!entry || typeof entry !== 'object') continue;
      const r = entry as Record<string, unknown>;
      if (typeof r.id !== 'string') continue;
      const items: ProjectItem[] = [];
      if (Array.isArray(r.items)) {
        for (const rawItem of r.items.slice(0, MAX_ITEMS)) {
          const item = parseItem(rawItem);
          if (item) items.push(item);
        }
      }
      projects.push({
        id: r.id.slice(0, 80),
        name: typeof r.name === 'string' ? r.name.slice(0, MAX_NAME_LENGTH) || DEFAULT_PROJECT_NAME : DEFAULT_PROJECT_NAME,
        createdAt: isNumber(r.createdAt) ? r.createdAt : Date.now(),
        items,
      });
    }
    return projects;
  } catch {
    return [];
  }
}

/** Write saved projects to this browser. Returns false when the browser will not store them. */
export function saveProjects(projects: Project[]): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects.slice(0, MAX_PROJECTS)));
    return true;
  } catch {
    // Storage can be full or blocked; the app still works for this visit.
    return false;
  }
}

export function loadLastProjectId(): string | null {
  try {
    return window.localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}

export function rememberProject(projectId: string): void {
  try {
    window.localStorage.setItem(LAST_PROJECT_KEY, projectId);
  } catch {
    // Ignore blocked storage.
  }
}

/** The project a save form should start on: the last one used, or the first one. */
export function defaultProjectId(projects: Project[]): string {
  const last = loadLastProjectId();
  if (last && projects.some((p) => p.id === last)) return last;
  return projects[0]?.id ?? '';
}

/** What was removed to stay inside a limit, so the app can say so. */
export type TrimKind = 'item' | 'project' | null;

export function createProject(
  projects: Project[],
  name: string,
): { projects: Project[]; project: Project; trimmed: TrimKind } {
  const project: Project = {
    id: newId('prj'),
    name: sanitizeName(name, DEFAULT_PROJECT_NAME),
    createdAt: Date.now(),
    items: [],
  };
  const all = [...projects, project];
  return { projects: all.slice(-MAX_PROJECTS), project, trimmed: all.length > MAX_PROJECTS ? 'project' : null };
}

/** Add an item to an existing project or to a new one. Returns the updated list and the project used. */
export function addProjectItem(
  projects: Project[],
  target: ProjectTarget,
  item: ProjectItem,
): { projects: Project[]; project: Project; trimmed: TrimKind } {
  // If the chosen project is gone, use the first project instead of making a new one.
  const existing =
    'projectId' in target
      ? (projects.find((project) => project.id === target.projectId) ?? projects[0])
      : undefined;
  if (existing) {
    const all = [...existing.items, item];
    const updated: Project = { ...existing, items: all.slice(-MAX_ITEMS) };
    return {
      projects: projects.map((p) => (p.id === existing.id ? updated : p)),
      project: updated,
      trimmed: all.length > MAX_ITEMS ? 'item' : null,
    };
  }
  const name = 'newProjectName' in target ? target.newProjectName : DEFAULT_PROJECT_NAME;
  const withItem: Project = { ...createProject(projects, name).project, items: [item] };
  // Put a freshly made project first so it is easy to find.
  const all = [withItem, ...projects];
  return { projects: all.slice(0, MAX_PROJECTS), project: withItem, trimmed: all.length > MAX_PROJECTS ? 'project' : null };
}

export function renameProject(projects: Project[], projectId: string, name: string): Project[] {
  const clean = sanitizeName(name, DEFAULT_PROJECT_NAME);
  return projects.map((project) => (project.id === projectId ? { ...project, name: clean } : project));
}

export function removeProject(projects: Project[], projectId: string): Project[] {
  return projects.filter((project) => project.id !== projectId);
}

export function removeProjectItem(projects: Project[], projectId: string, itemId: string): Project[] {
  return projects.map((project) =>
    project.id === projectId
      ? { ...project, items: project.items.filter((item) => item.id !== itemId) }
      : project,
  );
}

/** One short line about a saved measurement: kind and size. */
export function measureSummary(measure: MeasureGeometry): string {
  const { mode, points } = measure;
  if (points.length === 0) return 'Empty';
  if (mode === 'area') {
    if (points.length >= 3) return `Area · ${formatArea(polygonAreaSquareMeters(points))}`;
    if (points.length === 1) return 'Area spot';
    return `Area outline · ${formatDistance(pathLengthMeters(points))}`;
  }
  if (points.length === 1) return 'Measured spot';
  return `Line · ${formatDistance(pathLengthMeters(points))}`;
}

/** One short line about a saved view: 2D or 3D, surface and colours. */
export function viewSummary(view: SavedViewState): string {
  const monuments = view.monuments ? ' + monuments' : '';
  if (view.compare) {
    return `Compare ${STYLE_META[view.compare.left].short} / ${STYLE_META[view.compare.right].short}${monuments}`;
  }
  const where = view.view3d ? '3D land' : '2D map';
  const surface = STYLE_META[view.style].label;
  return `${where} · ${surface}${view.colors ? ' + height colours' : ''}${monuments}`;
}

/** Second line of a saved artifact: what it is, and the place it sits in. */
export function itemSummary(item: ProjectItem): string {
  const placeName = item.view.place.name;
  if (item.measure) return `${measureSummary(item.measure)} · ${placeName}`;
  return `${viewSummary(item.view)} · ${placeName}`;
}

export function formatSavedDate(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
