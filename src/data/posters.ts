/** Poster-style covers in public/covers (made by scripts/make-covers.py), used as moving imagery. */
export const POSTERS: string[] = [
  ...Array.from({ length: 8 }, (_, i) => `/covers/book_${i + 1}.svg`),
  ...Array.from({ length: 12 }, (_, i) => `/covers/poster_${String(i + 1).padStart(2, '0')}.svg`),
];
