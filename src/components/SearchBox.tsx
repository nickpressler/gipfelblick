import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUpRight, LoaderCircle, Search, X } from 'lucide-react';
import type { Place } from '../types';
import { searchLocalPlaces, searchPhotonPlaces } from '../lib/placeSearch';
import { haversineKm, normalizeText } from '../lib/geo';
import { CategoryIcon } from './CategoryIcon';

interface SearchBoxProps {
  onSelect(place: Place): void;
}

function resultSubtitle(place: Place): string {
  if (place.localName && normalizeText(place.localName) !== normalizeText(place.name)) {
    return `${place.localName} · ${place.region}`;
  }
  return place.region;
}

export function SearchBox({ onSelect }: SearchBoxProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<Place[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteFailed, setRemoteFailed] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const local = useMemo(() => searchLocalPlaces(query), [query]);

  useEffect(() => {
    const q = query.trim();
    if (normalizeText(q).length < 2) {
      setRemote([]);
      setRemoteLoading(false);
      setRemoteFailed(false);
      return;
    }

    setRemoteLoading(true);
    setRemoteFailed(false);
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchPhotonPlaces(q, controller.signal)
        .then((list) => {
          if (controller.signal.aborted) return;
          setRemote(list);
          setRemoteFailed(false);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setRemote([]);
          setRemoteFailed(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setRemoteLoading(false);
        });
    }, 420);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const results = useMemo(() => {
    const combined = [...local];
    for (const item of remote) {
      const duplicate = combined.some(
        (known) =>
          known.id === item.id ||
          haversineKm(known.lat, known.lon, item.lat, item.lon) < 1 ||
          (normalizeText(known.name) === normalizeText(item.name) &&
            haversineKm(known.lat, known.lon, item.lat, item.lon) < 8),
      );
      if (!duplicate) combined.push(item);
    }
    return combined.slice(0, 8);
  }, [local, remote]);

  useEffect(() => {
    setActive(0);
  }, [query, remote]);

  useEffect(() => {
    setActive((current) => Math.min(current, Math.max(0, results.length - 1)));
  }, [results.length]);

  useEffect(() => {
    if (!open) return;
    const onDocPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    return () => document.removeEventListener('pointerdown', onDocPointerDown);
  }, [open]);

  const showDropdown = open && query.trim().length > 0;
  const normalizedLength = normalizeText(query).length;

  const choose = (place: Place) => {
    onSelect(place);
    setQuery('');
    setOpen(false);
    setRemote([]);
    setRemoteLoading(false);
    inputRef.current?.blur();
  };

  const clear = () => {
    setQuery('');
    setRemote([]);
    setOpen(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!showDropdown) setOpen(true);
      else setActive((i) => (results.length === 0 ? 0 : (i + 1) % results.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (showDropdown) setActive((i) => (results.length === 0 ? 0 : (i - 1 + results.length) % results.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (showDropdown && results[active]) choose(results[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  return (
    <div className="search-wrap" ref={wrapRef}>
      <div className={`search-field ${showDropdown ? 'is-open' : ''}`}>
        <Search size={18} className="search-field__icon" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (query.trim()) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Town, mountain, lake or spot…"
          aria-label="Search for a town, mountain, lake or spot in Bavaria"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showDropdown && results[active] ? `${listId}-opt-${active}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="search"
        />
        {query && (
          <button type="button" className="search-clear" onClick={clear} aria-label="Clear search">
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>

      {showDropdown && (
        <div className="search-dropdown">
          {results.length > 0 ? (
            <ul id={listId} role="listbox" aria-label="Places in Bavaria" className="search-results">
              {results.map((place, index) => (
                <li
                  key={place.id}
                  id={`${listId}-opt-${index}`}
                  role="option"
                  aria-selected={index === active}
                  className={`search-result ${index === active ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(place)}
                >
                  <span className={`cat-tile cat-tile--sm tone-${place.category}`}>
                    <CategoryIcon category={place.category} size={16} />
                  </span>
                  <span className="search-result__text">
                    <strong>{place.name}</strong>
                    <small>{resultSubtitle(place)}</small>
                  </span>
                  <ArrowUpRight size={16} className="search-result__arrow" aria-hidden="true" />
                </li>
              ))}
            </ul>
          ) : (
            <div className="search-empty">
              {remoteLoading || (normalizedLength >= 2 && !remoteFailed) ? (
                <>
                  <LoaderCircle size={16} className="spin" aria-hidden="true" />
                  <span>Searching across Bavaria…</span>
                </>
              ) : (
                <span>No place found in Bavaria. Try a nearby town, or pick a suggestion from the guide.</span>
              )}
            </div>
          )}

          <div className="search-dropdown__foot">
            {remoteLoading && results.length > 0 ? (
              <>
                <LoaderCircle size={13} className="spin" aria-hidden="true" />
                <span>Looking for more places…</span>
              </>
            ) : remoteFailed ? (
              <span>Extra search is busy right now. Guide matches still work.</span>
            ) : (
              <span>Tip: press Enter to open the highlighted place.</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
