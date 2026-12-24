import type { AreaPreset, HeightGridData } from '../types';

/** Raw material of one downloaded area: official heights and the images of every surface. */
export interface AreaRecord {
  key: string;
  /** Geometry identity of the place, used by the 3D scene to tell places apart. */
  placeKey: string;
  label: string;
  savedAt: number;
  area: AreaPreset;
  heights: HeightGridData;
  images: {
    aerial: Blob | null;
    lidar: Blob | null;
    historic: Blob | null;
    /** Height colour image for the 2D map. Older records do not have it and build it on the fly. */
    colors?: Blob | null;
  };
}

const DB_NAME = 'gb_areas_v1';
const STORE = 'areas';
const MAX_AREAS = 40;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

function txDone(tx: IDBTransaction): Promise<boolean> {
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
    tx.onabort = () => resolve(false);
  });
}

/** Read one downloaded area, or null when it is not in this browser. */
export async function getArea(key: string): Promise<AreaRecord | null> {
  const db = await openDb();
  if (!db) return null;
  try {
    const tx = db.transaction(STORE, 'readonly');
    const record = await requestResult(tx.objectStore(STORE).get(key));
    if (!record || typeof record !== 'object') return null;
    const rec = record as AreaRecord;
    if (!rec.heights || !rec.images) return null;
    return rec;
  } catch {
    return null;
  }
}

/** Keys of all downloaded areas in this browser. */
export async function listAreaKeys(): Promise<string[]> {
  const db = await openDb();
  if (!db) return [];
  try {
    const tx = db.transaction(STORE, 'readonly');
    const keys = await requestResult(tx.objectStore(STORE).getAllKeys());
    return Array.isArray(keys) ? keys.map(String) : [];
  } catch {
    return [];
  }
}

/** Drop the oldest downloads when there are too many, so the store stays small. */
async function pruneAreas(db: IDBDatabase): Promise<void> {
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const request = store.getAll();
    request.onsuccess = () => {
      const all = Array.isArray(request.result) ? (request.result as AreaRecord[]) : [];
      if (all.length <= MAX_AREAS) return;
      all.sort((a, b) => a.savedAt - b.savedAt);
      for (const old of all.slice(0, all.length - MAX_AREAS)) store.delete(old.key);
    };
    await txDone(tx);
  } catch {
    // A failed prune must not break the download that just succeeded.
  }
}

/** Store one downloaded area. Returns false when the browser will not store it. */
export async function putArea(record: AreaRecord): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    const ok = await txDone(tx);
    if (ok) await pruneAreas(db);
    return ok;
  } catch {
    return false;
  }
}
