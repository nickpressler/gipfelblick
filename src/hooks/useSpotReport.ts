import { useEffect, useState } from 'react';
import type { SpotReport } from '../types';
import { fetchMonumentInfoAt, fetchPointHeight } from '../lib/api';
import { reverseGeocode } from '../lib/placeSearch';

export interface SpotTarget {
  lat: number;
  lon: number;
  /** Map zoom, used for the monument hit area. */
  zoom: number;
  /** Height that is already known (3D terrain); null or undefined asks the height service. */
  seedHeight?: number | null;
  /** Change this value to start a new reading of the same coordinates. */
  token?: string | number;
  /** Name of the search result or landmark that owns this temporary pin. */
  name?: string | null;
  /** Short kind label for a named temporary pin (for example "Summit" or "Town"). */
  detail?: string | null;
}

function makeInitialReport(target: SpotTarget, monuments: boolean): SpotReport {
  const hasSeed = typeof target.seedHeight === 'number' && Number.isFinite(target.seedHeight);
  return {
    lat: target.lat,
    lon: target.lon,
    name: target.name ?? null,
    detail: target.detail ?? null,
    height: hasSeed ? (target.seedHeight as number) : null,
    heightStatus: hasSeed ? 'ready' : 'loading',
    placeName: null,
    county: null,
    placeStatus: 'loading',
    monuments: [],
    monumentsStatus: monuments ? 'loading' : 'off',
  };
}

/**
 * Height, coordinates, nearest place and official monument text for one spot. The height,
 * place name and monument text come from separate services, so each shows up when ready.
 * With `networkDelay`, the card updates at once and the requests wait for the spot to rest.
 */
export function useSpotReport(
  target: SpotTarget | null,
  monuments: boolean,
  networkDelay = 0,
): SpotReport | null {
  const [report, setReport] = useState<SpotReport | null>(() =>
    target ? makeInitialReport(target, monuments) : null,
  );
  const lat = target?.lat;
  const lon = target?.lon;
  const zoom = target?.zoom;
  const seedHeight = target?.seedHeight;
  const token = target?.token;
  const name = target?.name;
  const detail = target?.detail;

  useEffect(() => {
    if (lat == null || lon == null || zoom == null) {
      setReport(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const hasSeed = typeof seedHeight === 'number' && Number.isFinite(seedHeight);
    setReport(makeInitialReport({ lat, lon, zoom, seedHeight, name, detail }, monuments));

    const patch = (fn: (prev: SpotReport) => SpotReport) => {
      setReport((prev) => {
        if (!prev || prev.lat !== lat || prev.lon !== lon) return prev;
        return fn(prev);
      });
    };

    const load = () => {
      if (signal.aborted) return;

      if (!hasSeed) {
        fetchPointHeight(lat, lon, signal)
          .then((value) => {
            if (signal.aborted) return;
            patch((prev) => ({
              ...prev,
              height: value,
              heightStatus: value == null ? 'none' : 'ready',
            }));
          })
          .catch((err: unknown) => {
            if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
            patch((prev) => ({ ...prev, height: null, heightStatus: 'error' }));
          });
      }

      reverseGeocode(lat, lon, signal)
        .then((info) => {
          if (signal.aborted) return;
          patch((prev) =>
            info
              ? { ...prev, placeName: info.placeName, county: info.county, placeStatus: 'ready' }
              : { ...prev, placeStatus: 'none' },
          );
        })
        .catch((err: unknown) => {
          if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
          patch((prev) => ({ ...prev, placeStatus: 'none' }));
        });

      if (monuments) {
        fetchMonumentInfoAt(lat, lon, zoom, signal)
          .then(({ features, ok }) => {
            if (signal.aborted) return;
            patch((prev) => ({
              ...prev,
              monuments: features,
              monumentsStatus: ok ? 'ready' : 'error',
            }));
          })
          .catch((err: unknown) => {
            if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
            patch((prev) => ({ ...prev, monuments: [], monumentsStatus: 'error' }));
          });
      }
    };

    let timer: number | undefined;
    if (networkDelay > 0) timer = window.setTimeout(load, networkDelay);
    else load();
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      controller.abort();
    };
  }, [lat, lon, zoom, seedHeight, token, name, detail, monuments, networkDelay]);

  return report;
}
