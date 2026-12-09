/**
 * The hero's floating cards. Edit freely: swap `image` for any file in /public, change a card's
 * shape, size or behaviour, or add/remove rows. Images are cropped to the card's shape (like
 * object-fit: cover), so any picture works.
 *
 *  shape  — 'portrait' 3:4 · 'tall' 2:3 · 'square' 1:1 · 'landscape' 4:3 · 'wide' 16:10
 *  size   — relative size, about 0.7 (small) to 1.4 (large)
 *  path   — 'burst': flies out of the centre toward you and off the edge, then comes round again
 *           'drift': wanders slowly right across the screen, through the headline, edge to edge
 *  speed  — 0.6 (lazy) to 1.4 (quick)
 *  screens— 'all' shows on phones too, 'tablet' on tablets and desktops, 'desktop' on desktops only
 */
export type CardShape = 'portrait' | 'tall' | 'square' | 'landscape' | 'wide';
export type CardPath = 'burst' | 'drift';

export interface HeroCardConfig {
  image: string;
  shape: CardShape;
  size: number;
  path: CardPath;
  speed: number;
  screens: 'all' | 'tablet' | 'desktop';
  /* The rest come from the admin's Homepage Visuals (see src/visuals); the built-in list leaves them out */
  /** an icon or emoji drawn on a coloured card, instead of a picture */
  glyph?: import('../visuals/glyph').GlyphSpec;
  /** 0..1, default 1 */
  opacity?: number;
  /** extra soft focus, 0..1 */
  blur?: number;
  /** rotation speed: 0 = none, 1 = normal */
  spin?: number;
  /** 1, or -1 to mirror the path (the other way round) */
  dir?: 1 | -1;
  /** shift of the path, in % of the screen width / height */
  offX?: number;
  offY?: number;
  /** heading in degrees; leave out for automatic */
  angle?: number | null;
  /** drawing order: higher is in front */
  zIndex?: number;
}

/** width / height of each shape */
export const SHAPE_ASPECT: Record<CardShape, number> = {
  portrait: 3 / 4,
  tall: 2 / 3,
  square: 1,
  landscape: 4 / 3,
  wide: 16 / 10,
};

export const HERO_CARDS: HeroCardConfig[] = [
  { image: '/covers/book_1.svg', shape: 'portrait', size: 1.15, path: 'burst', speed: 1.0, screens: 'all' },
  { image: '/covers/poster_01.svg', shape: 'square', size: 1.0, path: 'burst', speed: 0.9, screens: 'all' },
  { image: '/covers/book_2.svg', shape: 'tall', size: 0.95, path: 'drift', speed: 0.8, screens: 'all' },
  { image: '/covers/poster_02.svg', shape: 'landscape', size: 1.1, path: 'burst', speed: 1.15, screens: 'all' },
  { image: '/covers/book_3.svg', shape: 'portrait', size: 0.9, path: 'burst', speed: 1.05, screens: 'all' },
  { image: '/covers/poster_03.svg', shape: 'wide', size: 1.2, path: 'drift', speed: 0.7, screens: 'all' },
  { image: '/covers/book_4.svg', shape: 'square', size: 0.85, path: 'burst', speed: 1.25, screens: 'all' },
  { image: '/covers/poster_04.svg', shape: 'portrait', size: 1.3, path: 'burst', speed: 0.85, screens: 'all' },
  { image: '/covers/book_5.svg', shape: 'tall', size: 1.0, path: 'burst', speed: 1.1, screens: 'all' },
  { image: '/covers/poster_05.svg', shape: 'landscape', size: 0.9, path: 'drift', speed: 0.95, screens: 'all' },
  { image: '/covers/book_6.svg', shape: 'portrait', size: 1.05, path: 'burst', speed: 0.95, screens: 'all' },
  { image: '/covers/poster_06.svg', shape: 'square', size: 1.2, path: 'burst', speed: 1.0, screens: 'all' },
  { image: '/covers/book_7.svg', shape: 'portrait', size: 0.8, path: 'burst', speed: 1.3, screens: 'tablet' },
  { image: '/covers/poster_07.svg', shape: 'tall', size: 1.15, path: 'drift', speed: 0.75, screens: 'tablet' },
  { image: '/covers/book_8.svg', shape: 'landscape', size: 1.0, path: 'burst', speed: 1.0, screens: 'tablet' },
  { image: '/covers/poster_08.svg', shape: 'portrait', size: 0.95, path: 'burst', speed: 1.15, screens: 'tablet' },
  { image: '/covers/poster_09.svg', shape: 'wide', size: 0.9, path: 'burst', speed: 0.9, screens: 'tablet' },
  { image: '/covers/poster_10.svg', shape: 'square', size: 1.05, path: 'drift', speed: 0.85, screens: 'tablet' },
  { image: '/covers/poster_11.svg', shape: 'portrait', size: 1.2, path: 'burst', speed: 1.05, screens: 'tablet' },
  { image: '/covers/poster_12.svg', shape: 'tall', size: 0.85, path: 'burst', speed: 1.2, screens: 'tablet' },
  { image: '/covers/book_1.svg', shape: 'landscape', size: 0.8, path: 'burst', speed: 0.95, screens: 'tablet' },
  { image: '/covers/poster_02.svg', shape: 'portrait', size: 1.0, path: 'drift', speed: 1.0, screens: 'tablet' },
  { image: '/covers/book_3.svg', shape: 'square', size: 0.95, path: 'burst', speed: 1.1, screens: 'desktop' },
  { image: '/covers/poster_04.svg', shape: 'wide', size: 1.05, path: 'burst', speed: 0.8, screens: 'desktop' },
  { image: '/covers/book_5.svg', shape: 'portrait', size: 1.25, path: 'drift', speed: 0.65, screens: 'desktop' },
  { image: '/covers/poster_06.svg', shape: 'tall', size: 0.9, path: 'burst', speed: 1.25, screens: 'desktop' },
  { image: '/covers/book_7.svg', shape: 'square', size: 1.1, path: 'burst', speed: 0.9, screens: 'desktop' },
  { image: '/covers/poster_08.svg', shape: 'landscape', size: 1.15, path: 'burst', speed: 1.05, screens: 'desktop' },
  { image: '/covers/poster_10.svg', shape: 'portrait', size: 0.85, path: 'burst', speed: 1.35, screens: 'desktop' },
  { image: '/covers/poster_12.svg', shape: 'square', size: 1.0, path: 'drift', speed: 0.9, screens: 'desktop' },
];

/** the cards for a given screen width */
export const heroCardsFor = (width: number): HeroCardConfig[] => {
  const tier = width < 768 ? 'all' : width < 1100 ? 'tablet' : 'desktop';
  return HERO_CARDS.filter(
    (c) => c.screens === 'all' || (tier !== 'all' && c.screens === 'tablet') || (tier === 'desktop' && c.screens === 'desktop'),
  );
};
