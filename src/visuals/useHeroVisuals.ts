import { useEffect, useMemo, useRef, useState } from 'react';
import { API_ORIGIN } from '../lib/apiOrigin';
import { heroCardsFor, type HeroCardConfig } from '../data/heroCards';
import { toHeroCards } from './heroConfig';
import type { VisualConfig } from './types';

const CACHE_KEY = 'booknest.visuals.v1';
/** how long the hero waits for the saved design before falling back to the last one it saw */
const WAIT_MS = 700;

export const isVisualsPreview = () => new URLSearchParams(window.location.search).get('visualsPreview') === '1';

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
  const [config, setConfig] = useState<VisualConfig | null>(null);
  const [ready, setReady] = useState(false);
  const [version, setVersion] = useState(0);
  const width = useRef(typeof window === 'undefined' ? 1440 : window.innerWidth);

  useEffect(() => {
    if (preview) {
      const onMessage = (e: MessageEvent) => {
        if (e.origin !== window.location.origin || e.source !== window.parent) return;
        const data = e.data as { type?: string; config?: VisualConfig };
        if (data?.type !== 'booknest-visuals-preview' || !data.config) return;
        setConfig(data.config);
        setVersion((v) => v + 1);
        setReady(true);
      };
      window.addEventListener('message', onMessage);
      window.parent.postMessage({ type: 'booknest-visuals-ready' }, window.location.origin);
      return () => window.removeEventListener('message', onMessage);
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      ctrl.abort();
      setConfig(readCache());
      setReady(true);
    }, WAIT_MS);
    fetchLive(ctrl.signal).then((live) => {
      window.clearTimeout(timer);
      if (ctrl.signal.aborted && live === null) return;
      if (live) {
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(live));
        } catch {
          /* storage full or blocked: not important */
        }
      }
      setConfig(live ?? readCache());
      setReady(true);
    });
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [preview]);

  const cards: HeroCardConfig[] | undefined = useMemo(() => (config ? toHeroCards(config, width.current) : undefined), [config]);
  return { ready, preview, version, cards: cards ?? (ready ? heroCardsFor(width.current) : undefined) };
}
