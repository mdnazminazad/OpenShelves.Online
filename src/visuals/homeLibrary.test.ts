import { describe, expect, it, vi } from 'vitest';
import { heroCardsFor, type HeroCardConfig } from '../data/heroCards';
import { DEMO_BOOKS, HOME_BOOKS, homeGenres, homeState, pickSampleGenres, setHomeBooks } from '../api/books';
import type { PublicBook } from '../library/types';
import { loadShelfCovers, toHomeBook, withUploadedCovers } from './homeLibrary';

const card = (image: string, extra: Partial<HeroCardConfig> = {}): HeroCardConfig => ({ image, shape: 'square', size: 1, path: 'burst', speed: 1, screens: 'all', ...extra });

describe('uploaded covers in the opening scene', () => {
  it('leaves the demo content alone when there are no uploaded covers', () => {
    const cards = heroCardsFor(1440);
    expect(withUploadedCovers(cards, [])).toBe(cards);
  });

  it('swaps only the built-in demo pictures, keeping each card’s size, speed and path', () => {
    const cards = [
      card('/covers/book_1.svg', { size: 1.15, speed: 0.8, path: 'drift' }),
      card('/covers/poster_03.svg', { shape: 'wide' }),
      card('https://shelves.example.test/api/v1/media/abc/full', { shape: 'landscape' }), // the admin's own upload
      card('glyph:x', { glyph: { kind: 'icon', icon: 'star', emoji: null, color: '#fff', shape: 'square' } as never }),
    ];
    const out = withUploadedCovers(cards, ['https://shelves.example.test/m/1', 'https://shelves.example.test/m/2']);
    expect(out[0]).toMatchObject({ size: 1.15, speed: 0.8, path: 'drift', shape: 'portrait' });
    expect(out[0]!.image).toMatch(/\/m\/[12]$/);
    expect(out[1]!.image).toMatch(/\/m\/[12]$/);
    expect(out[1]!.shape).toBe('portrait'); // a cover is portrait: no stretching into a wide card
    expect(out[2]).toBe(cards[2]);
    expect(out[3]).toBe(cards[3]);
  });

  it('uses every uploaded book, and not the same one twice in a row', () => {
    const covers = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((x) => `https://x.test/${x}`);
    const out = withUploadedCovers(heroCardsFor(1440), covers).map((c) => c.image);
    expect(new Set(out)).toEqual(new Set(covers));
    out.slice(1).forEach((img, i) => expect(img).not.toBe(out[i]));
    expect(out.some((i) => i.includes('/covers/'))).toBe(false); // nothing of the demo is left
  });

  it('keeps the demo mix around a few uploaded books instead of repeating one book everywhere', () => {
    const cards = heroCardsFor(1440);
    const out = withUploadedCovers(cards, ['https://x.test/only']);
    const mine = out.filter((c) => c.image === 'https://x.test/only');
    expect(mine).toHaveLength(1);
    expect(out.filter((c) => c.image.includes('/covers/')).length).toBeGreaterThan(5);
    const three = withUploadedCovers(cards, ['https://x.test/a', 'https://x.test/b', 'https://x.test/c']);
    expect(new Set(three.filter((c) => c.image.startsWith('https://x.test/')).map((c) => c.image)).size).toBe(3);
  });
});

describe('uploaded books on the rest of the home page', () => {
  const pub = (over: Partial<PublicBook>): PublicBook => ({ id: 'id', slug: 's', title: 'T', shortDescription: null, description: null, authors: [], category: null, tags: [], language: 'English', publisher: null, publishedYear: null, isbn: null, pages: null, readingLevel: null, formats: [], price: null, currency: 'USD', availability: 'available', status: 'published', featured: false, rating: null, coverUrl: '/api/v1/media/m1/full', thumbUrl: null, links: [], files: [], metaTitle: null, metaDescription: null, createdAt: '', updatedAt: '', ...over });

  it('maps a public book, keeping missing values missing instead of inventing them', () => {
    const b = toHomeBook(pub({ title: 'Lantern', authors: [{ name: 'Mira', slug: 'mira' }, { name: 'Tom', slug: null }], category: { name: 'Cosy', slug: 'cosy' }, shortDescription: ' A blurb. ', featured: true }));
    expect(b).toMatchObject({ title: 'Lantern', author: 'Mira, Tom', genre: 'Cosy', blurb: 'A blurb.', rating: null, pages: null, publishYear: null, badge: 'Featured' });
    expect(b.coverImage).toContain('/api/v1/media/m1/full');
    expect(toHomeBook(pub({})).author).toBe('Unknown author');
    expect(toHomeBook(pub({ category: { name: 'Mystery', slug: 'mystery', parent: { name: 'Fiction', slug: 'fiction' } } })).genre).toBe('Fiction');
    expect(toHomeBook(pub({ status: 'coming_soon' })).badge).toBe('Coming soon');
  });

  it('swaps the shelf in place, falls back to the demo for an empty list, and offers the real categories', () => {
    expect(homeState.demo).toBe(true);
    expect(homeGenres()).toContain('Fantasy'); // the demo's seven
    setHomeBooks([]);
    expect(homeState.demo).toBe(true);
    expect(HOME_BOOKS.length).toBe(DEMO_BOOKS.length);
    const ref = HOME_BOOKS;
    setHomeBooks([toHomeBook(pub({ id: 'a', category: { name: 'Cosy', slug: 'c' } })), toHomeBook(pub({ id: 'b', category: { name: 'Cosy', slug: 'c' } })), toHomeBook(pub({ id: 'c', category: { name: 'Odd', slug: 'o' } }))]);
    expect(HOME_BOOKS).toBe(ref); // the same array, so sections that already imported it see the change
    expect(HOME_BOOKS.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(homeState.demo).toBe(false);
    expect(homeGenres()).toEqual(['Cosy', 'Odd']); // the biggest first
    expect(pickSampleGenres(['Fiction'])).toEqual(['Cosy', 'Odd']);
  });
});

describe('covers for each category in the opening scene', () => {
  it('gives Comics the published comics, and leaves empty categories to the usual covers', async () => {
    const asked: string[] = [];
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      return { ok: true, json: async () => ({ items: [url.includes('/comics') ? { slug: 'c1', coverUrl: '/api/v1/media/comic/full' } : { slug: 'b1', coverUrl: '/api/v1/media/book/full' }, { slug: 'x', coverUrl: null }] }) };
    });
    const out = await loadShelfCovers([
      { name: 'Comics', slug: 'comics', books: 0 },
      { name: 'Fiction', slug: 'fiction', books: 1 },
      { name: 'Poetry', slug: 'poetry', books: 0 },
    ]);
    vi.unstubAllGlobals();
    expect(out[0]).toHaveLength(1);
    expect(out[0]![0]!.src).toContain('/media/comic/full');
    expect(out[0]![0]!.href).toBe('/comics/c1');
    expect(out[1]![0]!.src).toContain('/media/book/full');
    expect(out[1]![0]!.href).toBe('/books/b1');
    expect(out[2]).toBeNull();
    expect(asked).toHaveLength(2); // nothing is asked for the empty category
  });
});
