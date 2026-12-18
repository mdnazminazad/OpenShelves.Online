import { API_ORIGIN } from '../lib/apiOrigin';
import type { Book } from '../api/books';
import type { HeroCardConfig } from '../data/heroCards';
import type { PublicBook } from '../library/types';

/**
 * What the home page's opening scene takes from the library: the covers of the books that have been uploaded, and the top-level
 * categories. The scene swirls these covers instead of the built-in demo ones, lists the categories beside its formations, and as
 * each category comes up it swirls that category's own books. With no books with covers the demo pictures swirl as before (the
 * category names still show); when the library cannot be reached in time, everything is the built-in demo.
 */
export interface HomeLibrary {
  /** absolute cover addresses, one per book */
  covers: string[];
  /** where each uploaded cover leads when clicked: cover address → that book's page */
  links: Record<string, string>;
  /** every top-level category, in the order the admin lists them */
  categories: HomeCategory[];
  /** the books for the rest of the home page (featured first, a shelf's worth) */
  books: Book[];
}

/** a swirling cover and the page it opens */
export interface ShelfItem {
  src: string;
  href: string;
}

/** the page behind a category's name: comics have their own section of the site */
export const categoryHref = (c: HomeCategory) => (c.slug === 'comics' && !c.books ? '/comics' : `/library/category/${c.slug}`);

export interface HomeCategory {
  name: string;
  slug: string;
  books: number;
}

/** how many books the home page's wall, catalog and stages are laid out for */
export const SHELF_SIZE = 12;

export function toHomeBook(b: PublicBook): Book {
  return {
    id: b.id,
    title: b.title,
    author: b.authors.map((a) => a.name).join(', ') || 'Unknown author',
    // a sub-category's book sits on its parent's shelf
    genre: b.category?.parent?.name ?? b.category?.name ?? 'Books',
    blurb: (b.shortDescription ?? '').trim(),
    coverImage: `${API_ORIGIN}${b.coverUrl}`,
    rating: b.rating,
    pages: b.pages,
    publishYear: b.publishedYear,
    badge: b.featured ? 'Featured' : b.status === 'coming_soon' ? 'Coming soon' : undefined,
  };
}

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
        get<{ items: Array<HomeCategory & { parent?: { slug: string } | null }> }>('/categories?all=1', ctrl.signal),
      ]);
      const withCover = (books?.items ?? []).filter((b) => b.coverUrl);
      const covers = [...new Set(withCover.map((b) => `${API_ORIGIN}${b.coverUrl}`))];
      const links = Object.fromEntries(withCover.map((b) => [`${API_ORIGIN}${b.coverUrl}`, `/books/${b.slug}`]));
      const categories = (cats?.items ?? [])
        .filter((c) => !c.parent)
        .map(({ name, slug, books }) => ({ name, slug, books }));
      if (!withCover.length && !categories.length) return null;
      // featured books first, then as the library lists them (newest first)
      const ordered = [...withCover].sort((a, b) => Number(b.featured) - Number(a.featured));
      return { covers, links, categories, books: ordered.slice(0, SHELF_SIZE).map(toHomeBook) };
    } finally {
      window.clearTimeout(timer);
    }
  })();
  return pending;
}

type ShelfAnswer = { slug: string; coverUrl: string | null };

/**
 * Each category's own covers (a parent's include its sub-categories'), in the categories' order. Comics are kept apart from books
 * in the library, so the "Comics" category also takes the published comics' covers. An empty list is a category with nothing in
 * it yet; `null` is one whose answer did not arrive, so the scene keeps what it is showing.
 */
export function loadShelfCovers(categories: HomeCategory[]): Promise<Array<ShelfItem[] | null>> {
  return Promise.all(
    categories.map(async (c) => {
      const isComics = c.slug === 'comics';
      // a category with nothing in it has no shelf of its own: its name still shows, and the swirl keeps its usual covers
      if (!c.books && !isComics) return null;
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 8000);
      const [books, comics] = await Promise.all([
        c.books ? get<{ items: ShelfAnswer[] }>(`/books?category=${encodeURIComponent(c.slug)}&pageSize=30`, ctrl.signal) : { items: [] },
        isComics ? get<{ items: ShelfAnswer[] }>('/comics?pageSize=48', ctrl.signal) : { items: [] },
      ]);
      window.clearTimeout(timer);
      if (!books || !comics) return null;
      const items = (list: ShelfAnswer[], base: string) => list.flatMap((x) => (x.coverUrl ? [{ src: `${API_ORIGIN}${x.coverUrl}`, href: `/${base}/${x.slug}` }] : []));
      const covers = [...items(comics.items, 'comics'), ...items(books.items, 'books')];
      return covers.length ? covers : null; // nothing with a cover to swirl: the usual covers stay
    }),
  );
}

const DEMO_COVER = /^\/covers\/(?:book|poster)_\d+\.svg$/;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** with at least this many uploaded covers, every demo picture is swapped; with fewer, the demo mix stays and each book appears once */
export const FULL_SWAP_AT = 8;

/**
 * Swaps the built-in demo pictures (book and poster artwork) for uploaded covers, and leaves everything else as the admin
 * designed it: pictures they uploaded themselves, icons and emoji cards, and every card's size, speed, path and position. With a
 * good number of covers they are dealt out with a stride, so neighbours in the swirl are rarely the same book. With only a few,
 * each one takes a single card, spread across the scene, and the demo covers swirl around them, so one book never fills the
 * whole scene. A cover is portrait, so a demo card with a square or wide shape becomes a portrait one of the same size.
 */
export function withUploadedCovers(cards: HeroCardConfig[], covers: string[]): HeroCardConfig[] {
  if (!covers.length) return cards;
  const swap = (c: HeroCardConfig, image: string): HeroCardConfig => ({ ...c, image, shape: c.shape === 'tall' ? 'tall' : 'portrait' });
  const isDemo = (c: HeroCardConfig) => !c.glyph && DEMO_COVER.test(c.image);
  if (covers.length < FULL_SWAP_AT) {
    const demo = cards.flatMap((c, i) => (isDemo(c) ? [i] : []));
    const slot = new Map(covers.slice(0, demo.length).map((src, j) => [demo[Math.floor(((j + 0.5) * demo.length) / Math.min(covers.length, demo.length))]!, src] as const));
    return cards.map((c, i) => (slot.has(i) ? swap(c, slot.get(i)!) : c));
  }
  let step = 3;
  while (covers.length > 1 && gcd(step, covers.length) !== 1) step++;
  let k = 0;
  return cards.map((c) => (isDemo(c) ? swap(c, covers[(k++ * step) % covers.length]!) : c));
}
