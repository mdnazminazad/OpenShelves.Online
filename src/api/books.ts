/**
 * The books the home page shows (its covers, wall, catalog, curator, plans and so on).
 *
 * `HOME_BOOKS` starts as the demo shelf below. Before the home page's code loads, main.tsx asks the API for the books that have
 * been uploaded (see visuals/homeLibrary.ts) and, when there are any with covers, `setHomeBooks` swaps them in, in place, so
 * every section that reads the list sees the real library. With no uploaded books, or no answer in time, the demo shelf stays.
 */

export interface Book {
  id: string;
  title: string;
  author: string;
  /** the book's category name (the demo shelf uses these seven; uploaded books bring their own) */
  genre: string;
  blurb: string;
  coverImage: string;
  /** null when the library has no value to show */
  rating: number | null;
  pages: number | null;
  publishYear: number | null;
  accentColor?: string;
  badge?: string;
}
export const DEMO_BOOKS: Book[] = [
  {
    id: 'book_1',
    title: 'The Starlight Archive',
    author: 'Elena Rostova',
    genre: 'Fantasy',
    blurb: 'A young cartographer discovers a forgotten library suspended between celestial realms, holding ancient truths about lost constellations.',
    coverImage: '/covers/book_1.svg',
    rating: 4.9,
    pages: 412,
    publishYear: 2026,
    accentColor: '#FF6B5D',
    badge: 'Monthly Pick',
  },
  {
    id: 'book_2',
    title: 'Whispers of the Deep Blue',
    author: 'Marcus Vance',
    genre: 'Fiction',
    blurb: 'An evocative tale of two estranged lighthouse keepers unravelling family secrets along the rugged coast of Scotland.',
    coverImage: '/covers/book_2.svg',
    rating: 4.8,
    pages: 328,
    publishYear: 2025,
    accentColor: '#A7C4B5',
    badge: 'Editor Pick',
  },
  {
    id: 'book_3',
    title: 'Quantum Horizon',
    author: 'Dr. Evelyn Reed',
    genre: 'Sci-Fi',
    blurb: 'When humanity receives a harmonic frequency signal from Titan, a rogue astronaut launches a solo mission across the edge of darkness.',
    coverImage: '/covers/book_3.svg',
    rating: 4.95,
    pages: 480,
    publishYear: 2026,
    accentColor: '#2C376B',
    badge: 'Trending',
  },
  {
    id: 'book_4',
    title: 'Shadows in the Glass House',
    author: 'Julian Thorne',
    genre: 'Thriller',
    blurb: 'A high-stakes psychological thriller centered on a secretive architectural firm with deadly secrets hidden in plain sight.',
    coverImage: '/covers/book_4.svg',
    rating: 4.7,
    pages: 350,
    publishYear: 2025,
    accentColor: '#FF6B5D',
  },
  {
    id: 'book_5',
    title: 'Letters from Paris',
    author: 'Clara Dupond',
    genre: 'Romance',
    blurb: 'Found vintage love letters in a Montmartre antique shop launch two strangers on a romantic scavenger hunt across Paris.',
    coverImage: '/covers/book_5.svg',
    rating: 4.85,
    pages: 310,
    publishYear: 2026,
    accentColor: '#A7C4B5',
  },
  {
    id: 'book_6',
    title: 'The Art of Deep Focus',
    author: 'Samantha Hayes',
    genre: 'Self-Help',
    blurb: 'Reclaim your cognitive stillness and build creative mastery in a world designed for endless digital distraction.',
    coverImage: '/covers/book_6.svg',
    rating: 4.9,
    pages: 260,
    publishYear: 2025,
    accentColor: '#F7F3E8',
  },
  {
    id: 'book_7',
    title: 'The Silk Road Rediscovered',
    author: 'Tariq Al-Mansoor',
    genre: 'Non-fiction',
    blurb: 'A captivating historical journey exploring ancient trade paths, lost oasis cities, and cultural exchanges that forged the modern world.',
    coverImage: '/covers/book_7.svg',
    rating: 4.75,
    pages: 410,
    publishYear: 2025,
    accentColor: '#A7C4B5',
  },
  {
    id: 'book_8',
    title: 'Chronicles of the Iron Crown',
    author: 'Gareth Pendelton',
    genre: 'Fantasy',
    blurb: 'An epic fantasy of rival dynasties, elemental magic, and a reluctant queen forced to unite fragmented kingdoms.',
    coverImage: '/covers/book_8.svg',
    rating: 4.92,
    pages: 540,
    publishYear: 2026,
    accentColor: '#FF6B5D',
  },
];

export async function getBooks(genre?: string): Promise<Book[]> {
  console.log('[API Stub] Books: Fetching book catalog', { genre });
  await new Promise((resolve) => setTimeout(resolve, 300));
  if (!genre || genre === 'All') {
    return HOME_BOOKS;
  }
  return HOME_BOOKS.filter((b) => b.genre.toLowerCase() === genre.toLowerCase());
}

// Replace with real Node.js + MySQL API calls
export async function getBookById(id: string): Promise<Book | undefined> {
  console.log('[API Stub] Books: Fetching book by ID', id);
  await new Promise((resolve) => setTimeout(resolve, 200));
  return HOME_BOOKS.find((b) => b.id === id);
}

/** the live list (see the top of this file) */
export const HOME_BOOKS: Book[] = [...DEMO_BOOKS];
/** true until uploaded books replace the demo shelf */
export const homeState = { demo: true };

/** replaces the demo shelf with uploaded books; an empty list leaves the demo as it is */
export function setHomeBooks(books: Book[]) {
  if (!books.length) return;
  HOME_BOOKS.splice(0, HOME_BOOKS.length, ...books);
  homeState.demo = false;
}

const DEMO_GENRES = ['Fiction', 'Non-fiction', 'Romance', 'Thriller', 'Sci-Fi', 'Fantasy', 'Self-Help'];

/** the categories to offer as filters and chips: the demo's seven, or the uploaded books' own, the biggest first */
export function homeGenres(max = 8): string[] {
  if (homeState.demo) return DEMO_GENRES;
  const count = new Map<string, number>();
  for (const b of HOME_BOOKS) count.set(b.genre, (count.get(b.genre) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([g]) => g);
}

/** decorative sample chips: the demo's own order, or the real categories */
export const pickSampleGenres = (demoOrder: string[], max = 6) => (homeState.demo ? demoOrder : homeGenres(max));
