/**
 * Books API Stubs
 * 
 * Replace with real Node.js + MySQL API calls (e.g. SELECT * FROM books WHERE genre = ?).
 */

export interface Book {
  id: string;
  title: string;
  author: string;
  genre: 'Fiction' | 'Non-fiction' | 'Romance' | 'Thriller' | 'Sci-Fi' | 'Fantasy' | 'Self-Help';
  blurb: string;
  coverImage: string;
  rating: number;
  pages: number;
  publishYear: number;
  accentColor?: string;
  badge?: string;
}

export const MOCK_BOOKS: Book[] = [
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

// Replace with real Node.js + MySQL API calls
export async function getBooks(genre?: string): Promise<Book[]> {
  console.log('[API Stub] Books: Fetching book catalog', { genre });
  await new Promise((resolve) => setTimeout(resolve, 300));
  if (!genre || genre === 'All') {
    return MOCK_BOOKS;
  }
  return MOCK_BOOKS.filter((b) => b.genre.toLowerCase() === genre.toLowerCase());
}

// Replace with real Node.js + MySQL API calls
export async function getBookById(id: string): Promise<Book | undefined> {
  console.log('[API Stub] Books: Fetching book by ID', id);
  await new Promise((resolve) => setTimeout(resolve, 200));
  return MOCK_BOOKS.find((b) => b.id === id);
}
