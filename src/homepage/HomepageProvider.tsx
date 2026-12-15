import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { API_ORIGIN } from '../lib/apiOrigin';
import type { PublicBook } from '../library/types';
import { SECTION_BY_ID } from './registry';
import { resolveContent } from './resolve';
import type { HomepageContent, HomepagePayload, StoredHomepage } from './types';

const CACHE_KEY = 'openshelves.homepage.v1';
const WAIT_MS = 1200;
/** a slow answer is still used (a moment late) if the visitor is still at the top; otherwise it is kept for next time */
const LATE_MS = 6000;

export type PreviewMode = 'none' | 'frame' | 'tab';
export const previewMode = (): PreviewMode => {
  const v = new URLSearchParams(window.location.search).get('homepagePreview');
  return v === '1' ? 'frame' : v === 'draft' ? 'tab' : 'none';
};

interface Value {
  ready: boolean;
  preview: PreviewMode;
  /** changes whenever a preview update arrives, so scenes can rebuild */
  version: number;
  content: HomepageContent;
  featuredBooks: PublicBook[];
}

const DEFAULT_VALUE: Value = { ready: true, preview: 'none', version: 0, content: resolveContent(null), featuredBooks: [] };
const Ctx = createContext<Value>(DEFAULT_VALUE);

const readCache = (): HomepagePayload | null => {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as HomepagePayload | null;
    return v && v.content?.schemaVersion === 1 ? v : null;
  } catch {
    return null;
  }
};

async function fetchJson(url: string, signal: AbortSignal | undefined, credentials: RequestCredentials = 'omit'): Promise<HomepagePayload | null> {
  try {
    const res = await fetch(url, { signal, credentials, headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<HomepagePayload>;
    return body.content && body.content.schemaVersion === 1 ? { content: body.content, featuredBooks: body.featuredBooks ?? [] } : null;
  } catch {
    return null;
  }
}

/**
 * Loads the home page's content: the live version from the API (waiting at most 0.7 s), else the last
 * version this browser saw, else the text the site shipped with. In the admin's preview (frame or tab)
 * it shows the unpublished draft instead.
 */
export function HomepageProvider({ children }: { children: ReactNode }) {
  const preview = useMemo(previewMode, []);
  const [payload, setPayload] = useState<HomepagePayload | null>(null);
  const [ready, setReady] = useState(false);
  const [version, setVersion] = useState(0);
  const first = useRef(true);

  useEffect(() => {
    if (preview === 'frame') {
      const onMessage = (e: MessageEvent) => {
        if (e.origin !== window.location.origin || e.source !== window.parent) return;
        const d = e.data as { type?: string; content?: StoredHomepage; featuredBooks?: PublicBook[] };
        if (d?.type !== 'openshelves-homepage-preview' || !d.content) return;
        setPayload({ content: d.content, featuredBooks: d.featuredBooks ?? [] });
        setVersion((v) => v + 1);
        setReady(true);
      };
      window.addEventListener('message', onMessage);
      window.parent.postMessage({ type: 'openshelves-homepage-ready' }, window.location.origin);
      return () => window.removeEventListener('message', onMessage);
    }
    const ctrl = new AbortController();
    if (preview === 'tab') {
      fetchJson(`${API_ORIGIN}/api/v1/admin/homepage/draft`, ctrl.signal, 'include').then((p) => {
        setPayload(p);
        setReady(true);
      });
      return () => ctrl.abort();
    }
    let waited = false;
    const started = Date.now();
    const timer = window.setTimeout(() => {
      waited = true;
      setPayload(readCache());
      setReady(true);
    }, WAIT_MS);
    const giveUp = window.setTimeout(() => ctrl.abort(), LATE_MS);
    fetchJson(`${API_ORIGIN}/api/v1/homepage`, ctrl.signal).then((p) => {
      window.clearTimeout(timer);
      window.clearTimeout(giveUp);
      if (ctrl.signal.aborted && !p) return;
      if (p) {
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(p));
        } catch {
          /* storage full or blocked: not important */
        }
      }
      if (!waited || (p && Date.now() - started < LATE_MS && window.scrollY < 100)) {
        setPayload(p ?? readCache());
        setReady(true);
      }
    });
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(giveUp);
      ctrl.abort();
    };
  }, [preview]);

  useEffect(() => {
    first.current = false;
  }, []);

  const value = useMemo<Value>(() => ({ ready, preview, version, content: resolveContent(payload?.content), featuredBooks: payload?.featuredBooks ?? [] }), [ready, preview, version, payload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useHomepage = () => useContext(Ctx);

/** A section's text: `t('title')`. Falls back to the shipped text, so components never show a blank by accident. */
export function useSectionText(sectionId: string) {
  const { content } = useHomepage();
  const fields = content.sections[sectionId]?.fields ?? {};
  const defs = SECTION_BY_ID[sectionId]?.fields ?? [];
  return (key: string) => fields[key] ?? defs.find((f) => f.key === key)?.default ?? '';
}
