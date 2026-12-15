import { API_ORIGIN } from '../lib/apiOrigin';
import type { Book } from '../api/books';
import type { HeroCardConfig } from '../data/heroCards';
import type { PublicBook } from '../library/types';

/**
 * What the home page's opening scene takes from the library: the covers of the books that have been uploaded, and the names of the
 * categories that have books. The scene swirls these instead of the built-in demo covers, and lists these categories beside its
 * formations. When the library has no books with covers (or cannot be reached in time) nothing here is used, and the built-in
 * demo content shows as before.
 */
export interface HomeLibrary {
  /** absolute cover addresses, one per book */
  covers: string[];
  /** category names, the ones with most books first */
  categories: string[];
  /** the books for the rest of the home page (featured first, a shelf's worth) */
  books: Book[];
}

/** how many books the home page's wall, catalog and stages are laid out for */
export const SHELF_SIZE = 12;

export function toHomeBook(b: PublicBook): Book {
  return {
    id: b.id,
    title: b.title,
    author: b.authors.map((a) => a.name).join(', ') || 'Unknown author',
    genre: b.category?.name ?? 'Books',
    blurb: (b.shortDescription ?? '').trim(),
    coverImage: `${API_ORIGIN}${b.coverUrl}`,
    rating: b.rating,
    pages: b.pages,
    publishYear: b.publishedYear,
    badge: b.featured ? 'Featured' : b.status === 'coming_soon' ? 'Coming soon' : undefined,
  };
}

/** the scene has six formations, each with a name beside it */
export const MAX_LABELS = 6;
const WAIT_MS = 1500;

let pending: Promise<HomeLibrary | null> | null = null;

async function get<T>(path: string, signal: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(`${API_ORIGIN}/api/v1${path}`, { signal, headers: { Accept: 'application/json' } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** one request per page load; `null` when there is nothing to show (no books, or the API did not answer in time) */
export function loadHomeLibrary(): Promise<HomeLibrary | null> {
  pending ??= (async () => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), WAIT_MS);
    try {
      const [books, cats] = await Promise.all([
        get<{ items: PublicBook[] }>('/books?pageSize=30', ctrl.signal),
        get<{ items: Array<{ name: string; books: number }> }>('/categories', ctrl.signal),
      ]);
      const withCover = (books?.items ?? []).filter((b) => b.coverUrl);
      if (!withCover.length) return null;
      const covers = [...new Set(withCover.map((b) => `${API_ORIGIN}${b.coverUrl}`))];
      const categories = (cats?.items ?? [])
        .filter((c) => c.books > 0)
        .sort((a, b) => b.books - a.books || a.name.localeCompare(b.name))
        .slice(0, MAX_LABELS)
        .map((c) => c.name);
      // featured books first, then as the library lists them (newest first)
      const ordered = [...withCover].sort((a, b) => Number(b.featured) - Number(a.featured));
      return { covers, categories, books: ordered.slice(0, SHELF_SIZE).map(toHomeBook) };
    } finally {
      window.clearTimeout(timer);
    }
  })();
  return pending;
}

const DEMO_COVER = /^\/covers\/(?:book|poster)_\d+\.svg$/;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/**
 * Swaps the built-in demo pictures (book and poster artwork) for uploaded covers, and leaves everything else as the admin
 * designed it: pictures they uploaded themselves, icons and emoji cards, and every card's size, speed, path and position. The
 * covers are dealt out with a stride, so neighbours in the swirl are rarely the same book. A cover is portrait, so a demo card
 * with a square or wide shape becomes a portrait one of the same size.
 */
export function withUploadedCovers(cards: HeroCardConfig[], covers: string[]): HeroCardConfig[] {
  if (!covers.length) return cards;
  let step = 3;
  while (covers.length > 1 && gcd(step, covers.length) !== 1) step++;
  let k = 0;
  return cards.map((c) => {
    if (c.glyph || !DEMO_COVER.test(c.image)) return c;
    const image = covers[(k++ * step) % covers.length]!;
    return { ...c, image, shape: c.shape === 'tall' ? 'tall' : 'portrait' };
  });
}
