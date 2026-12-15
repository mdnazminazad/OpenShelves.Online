import { describe, expect, it } from 'vitest';
import { heroCardsFor, type HeroCardConfig } from '../data/heroCards';
import { withUploadedCovers } from './homeLibrary';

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

  it('works with a single uploaded book', () => {
    const out = withUploadedCovers(heroCardsFor(1440), ['https://x.test/only']);
    expect(out.every((c) => c.image === 'https://x.test/only')).toBe(true);
  });
});
