import { useEffect, useMemo, useRef, useState } from 'react';
import { API_ORIGIN } from '../lib/apiOrigin';
import { heroCardsFor, type HeroCardConfig } from '../data/heroCards';
import { toHeroCards } from './heroConfig';
import { categoryHref, loadHomeLibrary, loadShelfCovers, withUploadedCovers, type HomeLibrary, type ShelfItem } from './homeLibrary';
import type { VisualConfig } from './types';

const CACHE_KEY = 'openshelves.visuals.v1';
/** how long the hero waits for the saved design before falling back to the last one it saw */
const WAIT_MS = 1200;

export const isVisualsPreview = () => new URLSearchParams(window.location.search).get('visualsPreview') === '1';
/** the admin's homepage preview shows the unpublished visuals too, so it is the whole page as it will be */
const isHomepagePreview = () => new URLSearchParams(window.location.search).has('homepagePreview');

const readCache = (): VisualConfig | null => {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as VisualConfig | null;
    return v && v.schemaVersion === 1 && Array.isArray(v.objects) ? v : null;
  } catch {
    return null;
  }
};

async function fetchLive(signal: AbortSignal): Promise<VisualConfig | null> {
  try {
    const res = await fetch(`${API_ORIGIN}/api/v1/visuals`, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const body = (await res.json()) as { config?: VisualConfig };
    return body.config && body.config.schemaVersion === 1 ? body.config : null;
  } catch {
    return null;
  }
}

/**
 * The hero's cards. The design comes from the admin's Homepage Visuals (the live version, which
 * honours scheduled changes); if the API can't be reached in time it falls back to the last design
 * this browser saw, then to the one shipped in the code.
 *
 * In the admin's preview frame (?visualsPreview=1) the design is received from the editor instead,
 * as it is being changed, and `version` bumps whenever it does so the scene can rebuild.
 */
export function useHeroVisuals() {
  const preview = useMemo(isVisualsPreview, []);
  const pagePreview = useMemo(isHomepagePreview, []);
  const [config, setConfig] = useState<VisualConfig | null>(null);
  const [ready, setReady] = useState(false);
  const [version, setVersion] = useState(0);
  // uploaded books: their covers swirl instead of the demo ones (the editor's own preview keeps showing exactly what is being edited)
  const [library, setLibrary] = useState<HomeLibrary | null>(null);
  const [libraryReady, setLibraryReady] = useState(preview);
  const [shelves, setShelves] = useState<Array<ShelfItem[] | null>>();
  const width = useRef(typeof window === 'undefined' ? 1440 : window.innerWidth);

  useEffect(() => {
    if (preview) {
      const onMessage = (e: MessageEvent) => {
        if (e.origin !== window.location.origin || e.source !== window.parent) return;
        const data = e.data as { type?: string; config?: VisualConfig };
        if (data?.type !== 'openshelves-visuals-preview' || !data.config) return;
        setConfig(data.config);
        setVersion((v) => v + 1);
        setReady(true);
      };
      window.addEventListener('message', onMessage);
      window.parent.postMessage({ type: 'openshelves-visuals-ready' }, window.location.origin);
      return () => window.removeEventListener('message', onMessage);
    }
    const ctrl = new AbortController();
    if (pagePreview) {
      fetch(`${API_ORIGIN}/api/v1/admin/visuals/draft`, { signal: ctrl.signal, credentials: 'include' })
        .then((r) => (r.ok ? (r.json() as Promise<{ config?: VisualConfig }>) : null))
        .then((b) => setConfig(b?.config && b.config.schemaVersion === 1 ? b.config : null))
        .catch(() => setConfig(null))
        .finally(() => setReady(true));
      return () => ctrl.abort();
    }
    // a slow answer is not thrown away: if the scene has already started with the last design this
    // browser saw, the new one is kept for the next visit instead of rebuilding the scene mid-intro
    let waited = false;
    const timer = window.setTimeout(() => {
      waited = true;
      setConfig(readCache());
      setReady(true);
    }, WAIT_MS);
    const giveUp = window.setTimeout(() => ctrl.abort(), 8000);
    fetchLive(ctrl.signal).then((live) => {
      window.clearTimeout(timer);
      window.clearTimeout(giveUp);
      if (ctrl.signal.aborted && live === null) return;
      if (live) {
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(live));
        } catch {
          /* storage full or blocked: not important */
        }
      }
      if (!waited) {
        setConfig(live ?? readCache());
        setReady(true);
      }
    });
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(giveUp);
      ctrl.abort();
    };
  }, [preview, pagePreview]);

  useEffect(() => {
    if (preview) return;
    let live = true;
    loadHomeLibrary()
      .then((l) => live && setLibrary(l))
      .catch(() => undefined)
      .finally(() => live && setLibraryReady(true));
    return () => {
      live = false;
    };
  }, [preview]);

  // each category's own books (and comics), fetched once the names are up
  useEffect(() => {
    if (!library?.categories.length) return;
    let live = true;
    // with nothing real anywhere, the demo pictures keep swirling rather than every name saying "coming soon"
    loadShelfCovers(library.categories).then((s) => live && (library.covers.length || s.some((x) => x?.length)) && setShelves(s));
    return () => {
      live = false;
    };
  }, [library]);

  const cards: HeroCardConfig[] | undefined = useMemo(() => {
    const base = config ? toHeroCards(config, width.current) : ready ? heroCardsFor(width.current) : undefined;
    return base && library && !preview ? withUploadedCovers(base, library.covers) : base;
  }, [config, ready, library, preview]);
  // names for the scene's formations: the library's own categories, when it has any
  const labels = useMemo(() => (library && !preview && library.categories.length ? library.categories.map((c) => c.name) : undefined), [library, preview]);
  const labelLinks = useMemo(() => (labels ? library!.categories.map(categoryHref) : undefined), [library, labels]);
  return { labelLinks, coverLinks: preview ? undefined : library?.links, ready: ready && libraryReady, preview: preview || pagePreview, version, cards, labels, shelves: preview ? undefined : shelves };
}
