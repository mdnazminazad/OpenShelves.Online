import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from '../lib/router';
import { Book3D, type BookHandle } from './Book3D';
import {
  ApiFail,
  addBookmark,
  downloadUrl,
  fetchManifest,
  pageUrl,
  removeBookmark,
  saveProgress,
  toPageInfo,
  useReader,
  loadAccount,
  type Manifest,
} from './api';
import { playPageTurn } from './sound';
import {
  buildLeaves,
  clampPage,
  fitContain,
  keyAction,
  leafIndexOfPage,
  leafLabel,
  localBookmarks,
  localProgress,
  medianRatio,
  pageBox,
  resumePage,
  sideAction,
  stepLeaf,
  swipeAction,
  type Action,
  type Leaf,
  type PageInfo,
} from './readerState';
import { useSeo } from './seo';
import { ZoomView } from './ZoomView';

type Load = { status: 'loading' } | { status: 'ready'; m: Manifest } | { status: 'login' } | { status: 'missing' } | { status: 'empty' } | { status: 'error'; message: string };

const store = () => (typeof window === 'undefined' ? null : window.localStorage);
const pref = (key: string) => {
  try {
    return store()?.getItem(`openshelves:reader:${key}`) ?? null;
  } catch {
    return null;
  }
};
const setPref = (key: string, value: string) => {
  try {
    store()?.setItem(`openshelves:reader:${key}`, value);
  } catch {
    /* private mode: the preference just is not remembered */
  }
};
const safeStore = {
  getItem: (k: string) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k: string, v: string) => {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
  removeItem: (k: string) => {
    try {
      window.localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  },
};

const supports3D = () => typeof CSS !== 'undefined' && CSS.supports?.('transform-style', 'preserve-3d') && CSS.supports?.('backface-visibility', 'hidden');
const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function useRoom(ref: React.RefObject<HTMLElement | null>) {
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setRoom({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return room;
}

export default function ComicReader({ slug }: { slug: string }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [token, setToken] = useState('');
  const [expiresAt, setExpiresAt] = useState(0);

  const fetchOnce = useCallback(async () => {
    const m = await fetchManifest(slug);
    setToken(m.token);
    setExpiresAt(new Date(m.expiresAt).getTime());
    return m;
  }, [slug]);

  useEffect(() => {
    let live = true;
    void loadAccount().catch(() => undefined);
    fetchOnce()
      .then((m) => live && setLoad({ status: 'ready', m }))
      .catch((err) => {
        if (!live) return;
        if (err instanceof ApiFail) {
          if (err.code === 'login_required') return setLoad({ status: 'login' });
          if (err.status === 404) return setLoad({ status: 'missing' });
          if (err.code === 'no_pages') return setLoad({ status: 'empty' });
          return setLoad({ status: 'error', message: err.message });
        }
        setLoad({ status: 'error', message: 'Something went wrong while opening this comic.' });
      });
    return () => {
      live = false;
    };
  }, [fetchOnce]);

  useSeo({ title: load.status === 'ready' ? `Reading ${load.m.comic.title} · OpenShelves` : 'Reader · OpenShelves', noindex: true, description: 'The OpenShelves comic reader.' });

  if (load.status === 'loading') return <Shell><Notice busy>Preparing your comic…</Notice></Shell>;
  if (load.status === 'login')
    return (
      <Shell>
        <Notice title="This comic is for registered readers">
          <p>It is free: just sign in or create an account to read it.</p>
          <Link to={`/account/sign-in?next=${encodeURIComponent(`/comics/${slug}/read`)}`} className="mt-5 inline-block rounded-full bg-white px-6 py-3 text-[15px] font-medium text-black">
            Sign in or register
          </Link>
          <p className="mt-4">
            <Link to={`/comics/${slug}`} className="text-sm underline">
              Back to the comic’s page
            </Link>
          </p>
        </Notice>
      </Shell>
    );
  if (load.status === 'missing' || load.status === 'empty')
    return (
      <Shell>
        <Notice title={load.status === 'empty' ? 'This comic has no pages yet' : 'This comic isn’t available'}>
          <p>{load.status === 'empty' ? 'Please check back soon.' : 'It may have been moved or removed.'}</p>
          <Link to="/comics" className="mt-5 inline-block rounded-full bg-white px-6 py-3 text-[15px] font-medium text-black">
            Browse comics
          </Link>
        </Notice>
      </Shell>
    );
  if (load.status === 'error')
    return (
      <Shell>
        <Notice title="We couldn’t open this comic">
          <p>{load.message}</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-5 cursor-pointer rounded-full bg-white px-6 py-3 text-[15px] font-medium text-black">
            Try again
          </button>
        </Notice>
      </Shell>
    );
  return <Reading m={load.m} token={token} expiresAt={expiresAt} refresh={fetchOnce} onToken={(t, e) => (setToken(t), setExpiresAt(e))} />;
}

const Shell = ({ children }: { children: ReactNode }) => (
  <div className="fixed inset-0 grid place-items-center px-6 text-center text-white" style={{ background: 'radial-gradient(ellipse at 50% 35%, #2b2b31 0%, #121215 70%)' }}>
    {children}
  </div>
);
const Notice = ({ title, busy, children }: { title?: string; busy?: boolean; children: ReactNode }) => (
  <div role={busy ? 'status' : undefined} className="max-w-md">
    {title && <h1 className="mb-2 text-2xl font-medium tracking-tight">{title}</h1>}
    <div className="text-white/75">{children}</div>
  </div>
);

// ───────────────────────── the reading screen ─────────────────────────

function Reading({ m, token, expiresAt, refresh, onToken }: { m: Manifest; token: string; expiresAt: number; refresh: () => Promise<Manifest>; onToken: (token: string, expiresAt: number) => void }) {
  const { comic } = m;
  const slug = comic.slug;
  const rtl = comic.readingDirection === 'rtl';
  const pages = useMemo<PageInfo[]>(() => toPageInfo(m), [m]);
  const count = pages.length;
  const { user } = useReader();
  const signedIn = Boolean(user) || m.signedIn;

  // how this reader likes to read
  const [twoPagePref, setTwoPagePref] = useState(() => (pref('two') ? pref('two') === '1' : comic.readingMode === 'spread'));
  const [flatPref, setFlatPref] = useState<'flat' | '3d' | null>(() => (pref('flat') as 'flat' | '3d' | null) ?? null);
  const [soundOn, setSoundOn] = useState(() => pref('sound') === '1'); // off until the reader turns it on
  const reduced = useMemo(prefersReducedMotion, []);
  const can3D = useMemo(() => Boolean(supports3D()) && new URLSearchParams(window.location.search).get('flat') !== '1', []);
  const flat = !can3D || flatPref === 'flat' || (flatPref === null && reduced);

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const bookRef = useRef<BookHandle>(null);
  const room = useRoom(stageRef);
  const twoPage = twoPagePref && room.w >= 760;
  const ratio = useMemo(() => medianRatio(pages), [pages]);
  const box = useMemo(() => pageBox(Math.max(200, room.w - (room.w > 700 ? 150 : 16)), Math.max(200, room.h - 24), ratio, twoPage), [room.w, room.h, ratio, twoPage]);
  const leaves = useMemo(() => buildLeaves(pages, twoPage), [pages, twoPage]);

  // where the reader left off: the further of what their account and this browser remember
  const resume = useMemo(() => resumePage(m.progress, localProgress.get(safeStore, slug, count), count), [m.progress, slug, count]);

  const [leafIndex, setLeafIndex] = useState<number | null>(null); // null until the first pages are ready
  const [zoomPage, setZoomPage] = useState<number | null>(null);
  const [bookmarks, setBookmarks] = useState<number[]>(() => (m.signedIn ? m.bookmarks : localBookmarks.list(safeStore, slug, count)));
  const [panel, setPanel] = useState<'bookmarks' | 'help' | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [jump, setJump] = useState('');
  const [announce, setAnnounce] = useState('');
  const [chrome, setChrome] = useState(true);
  const current = leafIndex !== null && leafIndex >= 0 ? leaves[leafIndex] : undefined;
  const currentPage = current?.[0] ?? 1;
  const pageRef = useRef(1);
  if (current) pageRef.current = current[0]!;

  const src = useCallback((n: number, size: 'thumb' | 'std' | 'zoom' = 'std') => pageUrl(slug, n, size, token), [slug, token]);
  const coverSrc = comic.coverUrl ? comic.coverUrl : null;

  // ───── first load: wait for the cover and the first page so the book does not open on blank paper ─────
  useEffect(() => {
    if (token === '' || leafIndex !== null || room.w === 0) return;
    let live = true;
    const wanted = [coverSrc, src(resume ?? 1)].filter((u): u is string => Boolean(u));
    const loads = wanted.map((u) => new Promise<void>((resolve) => Object.assign(new Image(), { onload: () => resolve(), onerror: () => resolve(), src: u })));
    void Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 7000))]).then(() => {
      if (live) setLeafIndex(flat ? leafIndexOfPage(leaves, resume ?? 1) : -1);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token === '', room.w === 0]);

  // keep the same page in view when the layout changes (a phone turned sideways, the spread toggle, flat or 3D)
  useEffect(() => {
    setLeafIndex((i) => (i === null || i < 0 ? i : leafIndexOfPage(leaves, pageRef.current)));
  }, [leaves]);
  useEffect(() => {
    // switching to flat from the closed cover starts on the first page
    if (flat) setLeafIndex((i) => (i === -1 ? leafIndexOfPage(leaves, resume ?? 1) : i));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flat]);

  // ───── the next pages are fetched before they are needed ─────
  const preloaded = useRef(new Set<string>());
  useEffect(() => {
    if (leafIndex === null) return;
    for (const off of [1, 2, -1]) {
      const leaf = leaves[leafIndex + off]; // from the closed cover (-1), the next leaves are 0 and 1
      for (const n of leaf ?? []) {
        const u = src(n);
        if (!preloaded.current.has(u)) {
          preloaded.current.add(u);
          new Image().src = u;
        }
      }
    }
  }, [leafIndex, leaves, src]);

  // ───── the page permission is renewed before it runs out, or after a page is refused ─────
  const renewing = useRef(false);
  const renew = useCallback(async () => {
    if (renewing.current) return;
    renewing.current = true;
    try {
      const next = await refresh();
      onToken(next.token, new Date(next.expiresAt).getTime());
      preloaded.current.clear();
    } catch {
      /* the next attempt will try again */
    } finally {
      window.setTimeout(() => (renewing.current = false), 5000);
    }
  }, [onToken, refresh]);
  useEffect(() => {
    const wait = Math.max(30_000, expiresAt - Date.now() - 5 * 60_000);
    const t = window.setTimeout(() => void renew(), wait);
    return () => window.clearTimeout(t);
  }, [expiresAt, renew]);

  // ───── saving the place ─────
  const furthest = current ? current[current.length - 1]! : null;
  useEffect(() => {
    if (!furthest) return;
    localProgress.set(safeStore, slug, furthest);
    const t = window.setTimeout(() => void saveProgress(slug, furthest).catch(() => undefined), 700);
    return () => window.clearTimeout(t);
  }, [furthest, slug]);
  useEffect(() => {
    if (current) setAnnounce(`Page ${leafLabel(current)} of ${count}`);
  }, [current, count]);

  // ───── bookmarks: saved to the account when signed in, otherwise in this browser ─────
  const toggleBookmark = useCallback(
    async (page: number) => {
      const has = bookmarks.includes(page);
      if (signedIn) {
        setBookmarks((b) => (has ? b.filter((x) => x !== page) : [...b, page].sort((x, y) => x - y)));
        try {
          await (has ? removeBookmark(slug, page) : addBookmark(slug, page));
        } catch {
          setBookmarks((b) => (has ? [...b, page].sort((x, y) => x - y) : b.filter((x) => x !== page)));
        }
      } else setBookmarks(localBookmarks.toggle(safeStore, slug, page, count));
      setAnnounce(has ? `Bookmark removed from page ${page}` : `Bookmarked page ${page}`);
    },
    [bookmarks, count, signedIn, slug],
  );

  // ───── moving around ─────
  const goToPage = useCallback(
    (n: number) => {
      const page = clampPage(n, count);
      setLeafIndex(leafIndexOfPage(leaves, page));
    },
    [count, leaves],
  );

  const act = useCallback(
    (a: Action) => {
      if (leafIndex === null || !a) return;
      if (a === 'next' || a === 'prev') {
        const dir = a === 'next' ? 1 : -1;
        if (flat) {
          const to = stepLeaf(leafIndex, dir, leaves.length);
          if (to !== null && to >= 0) {
            setLeafIndex(to);
            if (soundOn) playPageTurn();
          }
          return;
        }
        if (leafIndex === -1) return dir === 1 ? bookRef.current?.open() : undefined;
        bookRef.current?.turn(dir);
      } else if (a === 'first') goToPage(1);
      else if (a === 'last') goToPage(count);
      else if (a === 'zoom') setZoomPage(pageRef.current);
      else if (a === 'bookmark' && leafIndex >= 0) void toggleBookmark(pageRef.current);
      else if (a === 'mute') setSoundOn((s) => (setPref('sound', s ? '0' : '1'), !s));
      else if (a === 'fullscreen') {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void rootRef.current?.requestFullscreen?.().catch(() => undefined);
      }
    },
    [count, flat, goToPage, leafIndex, leaves.length, soundOn, toggleBookmark],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (zoomPage !== null || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const a = keyAction(e.key, rtl, e.shiftKey);
      if (!a || a === 'close') return;
      // a focused button keeps Space and Enter for itself
      if (a === 'next' && e.key === ' ' && tag === 'BUTTON') return;
      e.preventDefault();
      act(a);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act, rtl, zoomPage]);

  useEffect(() => {
    const on = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  // a tap on the page edge turns it; a double-tap (or double-click) zooms instead, so a tap waits a moment to see which it is
  const tapTimer = useRef(0);
  const onTap = useCallback(
    (side: 'left' | 'center' | 'right') => {
      if (tapTimer.current) {
        window.clearTimeout(tapTimer.current);
        tapTimer.current = 0;
        return;
      }
      tapTimer.current = window.setTimeout(() => {
        tapTimer.current = 0;
        if (side === 'center') setChrome((c) => !c);
        else act(sideAction(side, rtl));
      }, 240);
    },
    [act, rtl],
  );
  const onZoom = useCallback((page: number) => {
    window.clearTimeout(tapTimer.current);
    tapTimer.current = 0;
    setZoomPage(page);
  }, []);

  const onLeafChange = useCallback((i: number) => setLeafIndex(i), []);
  const onImageError = useCallback(() => void renew(), [renew]);
  const onTurnStart = useCallback(() => {
    if (soundOn) playPageTurn();
  }, [soundOn]);

  const closed = leafIndex === -1;
  const ready = leafIndex !== null;
  const writers = comic.writers.length ? `by ${comic.writers.join(', ')}` : '';
  const sub = [comic.volume ? `Vol. ${comic.volume}` : null, comic.issueNumber ? `Issue ${comic.issueNumber}` : null, writers].filter(Boolean).join(' · ');
  const atStart = flat ? (leafIndex ?? 0) <= 0 : closed;
  const atEnd = leafIndex !== null && leafIndex >= leaves.length - 1;

  const sideBtn = (side: 'left' | 'right') => {
    const a = sideAction(side, rtl);
    const disabled = !ready || (a === 'prev' ? atStart : atEnd);
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => act(a)}
        aria-label={a === 'next' ? 'Next page' : 'Previous page'}
        className="grid h-12 w-12 flex-none cursor-pointer place-items-center rounded-full bg-white/10 text-white backdrop-blur hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-30"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={side === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
        </svg>
      </button>
    );
  };

  return (
    <div ref={rootRef} role="region" aria-roledescription="comic reader" aria-label={`Reading ${comic.title}`} className="fixed inset-0 flex flex-col overflow-hidden text-white" style={{ background: 'radial-gradient(ellipse at 50% 30%, #2d2d34 0%, #17171b 55%, #0d0d10 100%)' }}>
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>

      <header className={`z-20 flex items-center gap-3 px-3 py-2.5 transition-opacity sm:px-5 ${chrome ? '' : 'pointer-events-none opacity-0'}`}>
        <Link to={`/comics/${slug}`} className="flex flex-none items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-2 text-sm font-medium hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white" aria-label={`Close the reader and go back to ${comic.title}`}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
          <span className="hidden sm:inline">Close</span>
        </Link>
        <div className="min-w-0 flex-1 text-center">
          <h1 className="truncate text-[15px] font-semibold leading-tight">{comic.title}</h1>
          {sub && <p className="truncate text-xs text-white/65">{sub}</p>}
        </div>
        <div className="flex flex-none items-center gap-1">
          <Tool label={`Bookmark page ${currentPage}`} pressed={bookmarks.includes(currentPage)} disabled={!ready || closed} onClick={() => act('bookmark')}>
            <path d="M6 3h12v18l-6-4-6 4z" fill={bookmarks.includes(currentPage) ? 'currentColor' : 'none'} />
          </Tool>
          <Tool label="Bookmarks" pressed={panel === 'bookmarks'} onClick={() => setPanel((p) => (p === 'bookmarks' ? null : 'bookmarks'))} className="hidden sm:grid">
            <path d="M4 6h16M4 12h16M4 18h10" />
          </Tool>
          <Tool label="Zoom in on this page" disabled={!ready || closed} onClick={() => act('zoom')}>
            <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5M11 8v6M8 11h6" />
          </Tool>
          <Tool label={soundOn ? 'Mute page-turn sound' : 'Turn page-turn sound on'} pressed={soundOn} onClick={() => act('mute')}>
            <path d={soundOn ? 'M4 9v6h4l5 4V5L8 9H4zM17 8a5 5 0 0 1 0 8M19.5 5.5a9 9 0 0 1 0 13' : 'M4 9v6h4l5 4V5L8 9H4zM17 9l5 6M22 9l-5 6'} />
          </Tool>
          <Tool label={fullscreen ? 'Leave full screen' : 'Full screen'} pressed={fullscreen} onClick={() => act('fullscreen')}>
            <path d={fullscreen ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
          </Tool>
          <Tool label="Reading options" pressed={panel === 'help'} onClick={() => setPanel((p) => (p === 'help' ? null : 'help'))}>
            <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v.01M12 12v5" />
          </Tool>
        </div>
      </header>

      {/* the options and bookmark panels */}
      {panel && (
        <div className="absolute right-3 top-14 z-30 w-[min(92vw,20rem)] rounded-2xl bg-[#26262c]/95 p-4 text-sm shadow-2xl ring-1 ring-white/10 backdrop-blur sm:right-5">
          {panel === 'bookmarks' ? (
            <>
              <h2 className="mb-2 font-semibold">Bookmarks</h2>
              {bookmarks.length === 0 ? (
                <p className="text-white/65">No bookmarks yet. Use the bookmark button, or press B, on a page.</p>
              ) : (
                <ul className="max-h-56 space-y-1 overflow-auto">
                  {bookmarks.map((p) => (
                    <li key={p} className="flex items-center justify-between gap-2">
                      <button type="button" className="cursor-pointer rounded-lg px-2 py-1.5 text-left hover:bg-white/10" onClick={() => (goToPage(p), setPanel(null))}>
                        Page {p}
                      </button>
                      <button type="button" className="cursor-pointer rounded-lg px-2 py-1 text-white/60 hover:bg-white/10 hover:text-white" aria-label={`Remove the bookmark on page ${p}`} onClick={() => void toggleBookmark(p)}>
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!signedIn && (
                <p className="mt-3 text-xs text-white/55">
                  Bookmarks are kept in this browser.{' '}
                  <Link to={`/account/sign-in?next=${encodeURIComponent(`/comics/${slug}/read`)}`} className="underline">
                    Sign in
                  </Link>{' '}
                  to keep them on every device.
                </p>
              )}
            </>
          ) : (
            <>
              <h2 className="mb-2 font-semibold">Reading options</h2>
              <div className="space-y-2">
                {can3D && (
                  <Option label="3D page turning" hint={flat ? 'Flat pages: simple and calm.' : 'Pages bend as they turn.'} on={!flat} onChange={(on) => (setFlatPref(on ? '3d' : 'flat'), setPref('flat', on ? '3d' : 'flat'))} />
                )}
                {room.w >= 760 && <Option label="Two pages at a time" hint="Wide screens only." on={twoPagePref} onChange={(on) => (setTwoPagePref(on), setPref('two', on ? '1' : '0'))} />}
                <Option label="Page-turn sound" hint="A soft paper sound. Off by default." on={soundOn} onChange={(on) => (setSoundOn(on), setPref('sound', on ? '1' : '0'))} />
              </div>
              {comic.allowDownload && (
                <a href={downloadUrl(slug)} className="mt-3 inline-block rounded-full bg-white/10 px-4 py-2 font-medium hover:bg-white/20">
                  Download this comic
                </a>
              )}
              <p className="mt-3 text-xs leading-relaxed text-white/55">
                Keys: {rtl ? '← next, → back' : '→ next, ← back'} · Space next · Home / End · + zoom · F full screen · B bookmark · M sound. Drag, swipe or tap a page edge to turn. Double-click or double-tap a page to zoom.
              </p>
            </>
          )}
        </div>
      )}

      {/* the reading stage */}
      <div ref={stageRef} className="relative flex min-h-0 flex-1 items-center justify-center gap-2 px-2 sm:gap-4 sm:px-4">
        {room.w > 700 && sideBtn('left')}
        <div className="relative flex min-w-0 flex-1 items-center justify-center" style={{ height: '100%' }}>
          {/* a soft table under the book */}
          {ready && !flat && <div aria-hidden="true" className="pointer-events-none absolute bottom-[4%] left-1/2 h-10 -translate-x-1/2 rounded-[50%] bg-black/55 blur-2xl" style={{ width: (twoPage ? box.w * 2 : box.w) * 0.85 }} />}
          {!ready || room.w === 0 ? (
            <p role="status" className="text-sm text-white/70">
              <span className="mr-2 inline-block h-3.5 w-3.5 rounded-full border-2 border-white/80 border-t-transparent align-[-2px] motion-safe:animate-spin" />
              Loading the pages…
            </p>
          ) : flat ? (
            <FlatStage leaf={current ?? leaves[0]} pages={pages} twoPage={twoPage} rtl={rtl} box={box} src={src} onTap={onTap} onZoom={onZoom} onImageError={onImageError} />
          ) : (
            <Book3D
              ref={bookRef}
              pages={pages}
              leaves={leaves}
              twoPage={twoPage}
              rtl={rtl}
              leafIndex={leafIndex!}
              box={box}
              src={(n) => src(n)}
              cover={coverSrc}
              title={comic.title}
              instant={false}
              onLeafChange={onLeafChange}
              onTap={onTap}
              onZoom={onZoom}
              onImageError={onImageError}
              onTurnStart={onTurnStart}
            />
          )}
          {ready && closed && !flat && (
            <div className="absolute inset-x-0 bottom-3 z-20 flex flex-wrap items-center justify-center gap-3 px-4">
              <button type="button" onClick={() => bookRef.current?.open()} className="cursor-pointer rounded-full bg-white px-6 py-3 text-[15px] font-medium text-black shadow-lg hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                Open the book
              </button>
              {resume && (
                <button
                  type="button"
                  onClick={() => setLeafIndex(leafIndexOfPage(leaves, resume))}
                  className="cursor-pointer rounded-full bg-[#2a2a31]/95 px-6 py-3 text-[15px] font-medium text-white shadow-lg ring-1 ring-white/25 backdrop-blur hover:bg-[#383842] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  Continue reading · page {resume}
                </button>
              )}
            </div>
          )}
        </div>
        {room.w > 700 && sideBtn('right')}
      </div>

      <footer className={`z-20 px-3 pb-3 pt-2 transition-opacity sm:px-5 ${chrome ? '' : 'pointer-events-none opacity-0'}`}>
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          {room.w <= 700 && sideBtn('left')}
          <div className="min-w-0 flex-1">
            <input
              type="range"
              min={1}
              max={count}
              value={closed || !ready ? 1 : currentPage}
              disabled={!ready}
              onChange={(e) => goToPage(Number(e.target.value))}
              aria-label="Page progress"
              aria-valuetext={`Page ${closed ? 1 : leafLabel(current)} of ${count}`}
              className="block h-2 w-full cursor-pointer accent-white"
              style={{ direction: rtl ? 'rtl' : 'ltr' }}
            />
            <div className="mt-1.5 flex items-center justify-between gap-3 text-xs text-white/70">
              <span aria-hidden="true">
                {closed ? 'Cover' : `Page ${leafLabel(current)}`} of {count}
              </span>
              <form
                className="flex items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (jump.trim() && ready) {
                    goToPage(Number(jump));
                    setJump('');
                  }
                }}
              >
                <label htmlFor="jump-page" className="sr-only">
                  Jump to page
                </label>
                <input id="jump-page" inputMode="numeric" value={jump} onChange={(e) => setJump(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="Go to…" className="w-20 rounded-full bg-white/10 px-3 py-1.5 text-center text-xs text-white placeholder:text-white/45 focus-visible:outline-2 focus-visible:outline-white" />
                <button type="submit" className="cursor-pointer rounded-full bg-white/10 px-3 py-1.5 hover:bg-white/20">
                  Go
                </button>
              </form>
            </div>
          </div>
          {room.w <= 700 && sideBtn('right')}
        </div>
      </footer>

      {zoomPage !== null && <ZoomView src={src(zoomPage, 'zoom')} alt={`Page ${zoomPage} of ${comic.title}`} onClose={() => setZoomPage(null)} />}
    </div>
  );
}

function Tool({ label, pressed, disabled, onClick, className = '', children }: { label: string; pressed?: boolean; disabled?: boolean; onClick: () => void; className?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={`${className} grid h-10 w-10 cursor-pointer place-items-center rounded-full hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-35 ${pressed ? 'bg-white/20' : ''}`}
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}

function Option({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3">
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-xs text-white/55">{hint}</span>
      </span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 flex-none accent-white" />
    </label>
  );
}

/**
 * The simple reader: the same pages with no animation. Used when the visitor prefers reduced motion, picks it, or the browser
 * cannot do 3D. It has the same taps, swipes, keys and zoom.
 */
function FlatStage({ leaf, pages, twoPage, rtl, box, src, onTap, onZoom, onImageError }: { leaf: Leaf | undefined; pages: PageInfo[]; twoPage: boolean; rtl: boolean; box: { w: number; h: number }; src: (n: number) => string; onTap: (side: 'left' | 'center' | 'right') => void; onZoom: (n: number) => void; onImageError: () => void }) {
  const down = useRef<{ x: number; y: number } | null>(null);
  const ordered = rtl && leaf && leaf.length === 2 ? [leaf[1]!, leaf[0]!] : (leaf ?? []);
  const wide = leaf && leaf.length === 1 && pages.find((p) => p.n === leaf[0])?.spread;
  const w = wide ? box.w * 2 : box.w;
  return (
    <div
      className="relative flex touch-pan-y select-none items-center justify-center"
      style={{ height: box.h, width: twoPage ? box.w * 2 : box.w }}
      onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
      onPointerUp={(e) => {
        const d = down.current;
        down.current = null;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        const s = swipeAction(dx, dy, rtl);
        const rect = e.currentTarget.getBoundingClientRect();
        if (s) onTap(s === 'next' ? (rtl ? 'left' : 'right') : rtl ? 'right' : 'left');
        else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
          const x = (e.clientX - rect.left) / rect.width;
          onTap(x < 0.28 ? 'left' : x > 0.72 ? 'right' : 'center');
        }
      }}
      onDoubleClick={(e) => {
        const n = Number((e.target as HTMLElement).closest('[data-page]')?.getAttribute('data-page'));
        if (n) onZoom(n);
      }}
    >
      {ordered.map((n) => {
        const p = pages.find((x) => x.n === n);
        const r = p ? fitContain(w, box.h, p.w, p.h) : { w, h: box.h, x: 0, y: 0 };
        return (
          <div key={n} data-page={n} className="relative flex-none overflow-hidden rounded-sm bg-[#f4efe4] shadow-2xl" style={{ width: wide ? box.w * 2 : box.w, height: box.h }}>
            <img src={src(n)} alt={`Page ${n}`} draggable={false} decoding="async" onError={onImageError} className="absolute max-w-none select-none" style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />
          </div>
        );
      })}
    </div>
  );
}
