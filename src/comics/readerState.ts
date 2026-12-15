/**
 * The reader's logic without any screen: how pages pair up into "leaves" (what is on view at once), where each page sits,
 * what keys and swipes mean (including right-to-left manga), the shape of a page turn, and where progress and bookmarks are saved.
 * Pure functions, so they can be tested without a browser.
 */

export interface PageInfo {
  /** 1-based page number */
  n: number;
  w: number;
  h: number;
  /** a wide page (a double-page spread): always shown alone, across both halves */
  spread: boolean;
}

/** the page numbers on view together: one, or two facing pages */
export type Leaf = number[];

/** the first page (the cover) stands alone, a spread stands alone, the rest pair up 2–3, 4–5… (a spread restarts the pairing) */
export function buildLeaves(pages: PageInfo[], twoPage: boolean): Leaf[] {
  if (!twoPage) return pages.map((p) => [p.n]);
  const leaves: Leaf[] = [];
  let i = 0;
  while (i < pages.length) {
    const p = pages[i]!;
    const next = pages[i + 1];
    if (i === 0 || p.spread || !next || next.spread) {
      leaves.push([p.n]);
      i += 1;
    } else {
      leaves.push([p.n, next.n]);
      i += 2;
    }
  }
  return leaves;
}

export interface LeafLayout {
  /** the page on the left half, the right half, or the one page across both halves */
  left: number | null;
  right: number | null;
  wide: number | null;
}

/** Where each page of a leaf sits. The cover page is on the right (the book opens from the left); a lone last page is on the left. */
export function leafLayout(leaf: Leaf | undefined, index: number, pages: PageInfo[], twoPage: boolean): LeafLayout {
  if (!leaf) return { left: null, right: null, wide: null };
  if (!twoPage) return { left: null, right: leaf[0] ?? null, wide: null };
  if (leaf.length === 2) return { left: leaf[0]!, right: leaf[1]!, wide: null };
  const n = leaf[0]!;
  if (pages.find((p) => p.n === n)?.spread) return { left: null, right: null, wide: n };
  return index === 0 ? { left: null, right: n, wide: null } : { left: n, right: null, wide: null };
}

export const leafIndexOfPage = (leaves: Leaf[], page: number) => Math.max(0, leaves.findIndex((l) => l.includes(page)));

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const clampPage = (n: number, count: number) => clamp(Math.round(Number.isFinite(n) ? n : 1), 1, Math.max(1, count));

/** "3" or "4–5": what to call the pages on view */
export const leafLabel = (leaf: Leaf | undefined) => (!leaf ? '' : leaf.length === 2 ? `${leaf[0]}–${leaf[1]}` : String(leaf[0]));

/** the usual width / height of a page of this comic (spreads ignored), for sizing the book */
export function medianRatio(pages: PageInfo[]): number {
  const r = pages.filter((p) => !p.spread && p.w > 0 && p.h > 0).map((p) => p.w / p.h).sort((a, b) => a - b);
  return r.length ? r[Math.floor(r.length / 2)]! : 2 / 3;
}

/** the biggest rectangle of the image's shape that fits the box, centred: pages of any shape show whole, never cropped */
export function fitContain(boxW: number, boxH: number, imgW: number, imgH: number) {
  if (imgW <= 0 || imgH <= 0) return { w: boxW, h: boxH, x: 0, y: 0 };
  const s = Math.min(boxW / imgW, boxH / imgH);
  const w = imgW * s;
  const h = imgH * s;
  return { w, h, x: (boxW - w) / 2, y: (boxH - h) / 2 };
}

/** the size of one page of the book so that it fits the room: one page, or two side by side */
export function pageBox(roomW: number, roomH: number, ratio: number, twoPage: boolean) {
  const halves = twoPage ? 2 : 1;
  const h = Math.max(120, Math.min(roomH, roomW / (ratio * halves)));
  return { w: Math.round(h * ratio), h: Math.round(h) };
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * The look of a page turn at progress p (0 to 1, in the direction of travel).
 * `a` is the angle of the turning sheet's hinge, `bend` how much each strip of the sheet lags the one before it (the curl, biggest
 * mid-turn), `shade` how dark the shadow under the sheet is. Turning back plays the same turn in reverse.
 */
export function turnPose(p: number, dir: 1 | -1) {
  const q = clamp(dir === 1 ? p : 1 - p, 0, 1);
  return { a: -180 * q, bend: 9 * Math.sin(Math.PI * q), shade: Math.sin(Math.PI * q) };
}

export type Action = 'next' | 'prev' | 'first' | 'last' | 'zoom' | 'fullscreen' | 'close' | 'bookmark' | 'mute' | null;

/** what a key does. In a right-to-left comic the arrows follow the pages: the left arrow goes forward. */
export function keyAction(key: string, rtl: boolean, shift = false): Action {
  switch (key) {
    case 'ArrowRight':
      return rtl ? 'prev' : 'next';
    case 'ArrowLeft':
      return rtl ? 'next' : 'prev';
    case 'PageDown':
      return 'next';
    case 'PageUp':
      return 'prev';
    case ' ':
      return shift ? 'prev' : 'next';
    case 'Home':
      return 'first';
    case 'End':
      return 'last';
    case '+':
    case '=':
    case 'z':
      return 'zoom';
    case 'f':
      return 'fullscreen';
    case 'b':
      return 'bookmark';
    case 'm':
      return 'mute';
    case 'Escape':
      return 'close';
    default:
      return null;
  }
}

/** A swipe or drag: mostly sideways and long enough. Swiping left goes forward, except in a right-to-left comic. */
export function swipeAction(dx: number, dy: number, rtl: boolean, minPx = 48): 'next' | 'prev' | null {
  if (Math.abs(dx) < minPx || Math.abs(dx) < Math.abs(dy) * 1.2) return null;
  const forward = dx < 0;
  return (rtl ? !forward : forward) ? 'next' : 'prev';
}

/** an on-screen side button or edge tap: the left side goes back, except in a right-to-left comic */
export const sideAction = (side: 'left' | 'right', rtl: boolean): 'next' | 'prev' => ((side === 'right') !== rtl ? 'next' : 'prev');

/** Which leaf to show after a turn, and whether it is allowed. -1 is the closed cover. */
export function stepLeaf(current: number, dir: 1 | -1, count: number): number | null {
  const next = current + dir;
  return next < -1 || next >= count ? null : next;
}

// ───────────── saved place ─────────────

export interface KV {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const progressKey = (slug: string) => `openshelves:comic:${slug}:page`;
const bookmarksKey = (slug: string) => `openshelves:comic:${slug}:bookmarks`;

/** where a visitor without an account stopped: kept in their own browser */
export const localProgress = {
  get(store: KV, slug: string, pageCount: number): number | null {
    const v = Number(store.getItem(progressKey(slug)));
    return Number.isInteger(v) && v >= 1 && v <= pageCount ? v : null;
  },
  set(store: KV, slug: string, page: number) {
    store.setItem(progressKey(slug), String(page));
  },
  clear(store: KV, slug: string) {
    store.removeItem(progressKey(slug));
  },
};

export const localBookmarks = {
  list(store: KV, slug: string, pageCount: number): number[] {
    try {
      const v = JSON.parse(store.getItem(bookmarksKey(slug)) ?? '[]') as unknown;
      return Array.isArray(v) ? [...new Set(v.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= pageCount))].sort((a, b) => a - b) : [];
    } catch {
      return [];
    }
  },
  /** adds the page if it is not bookmarked, removes it if it is; returns the new list */
  toggle(store: KV, slug: string, page: number, pageCount: number): number[] {
    const now = localBookmarks.list(store, slug, pageCount);
    const next = now.includes(page) ? now.filter((n) => n !== page) : [...now, page].sort((a, b) => a - b);
    store.setItem(bookmarksKey(slug), JSON.stringify(next));
    return next;
  },
};

/** the page to offer "Continue reading" from: the further of what the account and this browser remember, never the first page */
export function resumePage(serverPage: number | null, localPage: number | null, pageCount: number): number | null {
  const best = Math.max(serverPage ?? 0, localPage ?? 0);
  return best > 1 && best <= pageCount ? best : null;
}
