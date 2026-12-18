import { call, ApiFail, loadAccount, register, signIn, signOut, useReader, type ReaderUser } from '../lib/readerAccount';
import type { PageInfo } from './readerState';

export type CreditRole = 'writer' | 'artist' | 'penciler' | 'inker' | 'colorist' | 'letterer' | 'cover_artist';
export const ROLE_LABEL: Record<CreditRole, string> = {
  writer: 'Writer',
  artist: 'Artist',
  penciler: 'Penciler',
  inker: 'Inker',
  colorist: 'Colorist',
  letterer: 'Letterer',
  cover_artist: 'Cover artist',
};

export interface Person {
  name: string;
  slug: string;
}

export interface ComicCard {
  id: string;
  slug: string;
  title: string;
  issueNumber: string | null;
  volume: string | null;
  storyArc: string | null;
  publisher: string | null;
  publishedYear: number | null;
  publishedMonth: number | null;
  genre: string | null;
  genreSlug: string | null;
  language: string;
  ageRating: string | null;
  pageCount: number;
  readingDirection: 'ltr' | 'rtl';
  readingMode: 'single' | 'spread';
  access: 'public' | 'registered' | 'private';
  featured: boolean;
  coverUrl: string | null;
  coverThumbUrl: string | null;
  series: { name: string; slug: string } | null;
  writers: Person[];
}

export interface ComicDetail extends Omit<ComicCard, 'writers'> {
  synopsis: string | null;
  characters: string[];
  credits: Record<CreditRole, Person[]>;
  tags: Person[];
  copyrightHolder: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  allowDownload: boolean;
  requiresLogin: boolean;
  canRead: boolean;
  /** staff looking at something the public cannot see */
  preview: boolean;
  status?: 'draft' | 'published' | 'archived';
  updatedAt: string;
  siblings: { previous: ComicCard | null; next: ComicCard | null };
}

export interface Listing {
  items: ComicCard[];
  total: number;
  page: number;
  pageSize: number;
  context: { type: string; name: string; slug: string; description: string | null } | null;
  featured: ComicCard[];
}

export interface Filters {
  languages?: string[];
  series: Array<{ name: string; slug: string; count: number }>;
  writers: Array<Person & { count: number }>;
  artists: Array<Person & { count: number }>;
  publishers: Array<{ name: string; count: number }>;
  genres: Array<{ name: string; slug: string; count: number }>;
}

export interface Manifest {
  comic: {
    id: string;
    slug: string;
    title: string;
    issueNumber: string | null;
    volume: string | null;
    writers: string[];
    readingDirection: 'ltr' | 'rtl';
    readingMode: 'single' | 'spread';
    pageCount: number;
    allowDownload: boolean;
    watermark: boolean;
    coverUrl: string | null;
  };
  pages: Array<{ n: number; w: number; h: number; spread: boolean }>;
  token: string;
  expiresAt: string;
  progress: number | null;
  bookmarks: number[];
  signedIn: boolean;
  preview: boolean;
}
export const toPageInfo = (m: Manifest): PageInfo[] => m.pages.map((p) => ({ n: p.n, w: p.w, h: p.h, spread: p.spread }));

export { ApiFail, call, loadAccount, register, signIn, signOut, useReader, type ReaderUser };
import { API_ORIGIN } from '../lib/apiOrigin';

// ───────────── comics ─────────────

export const fetchListing = (query: Record<string, string | number | undefined>) => call<Listing>('GET', '/comics', undefined, query);
export const fetchFilters = () => call<Filters>('GET', '/comics/filters');
export const fetchComic = (slug: string) => call<ComicDetail>('GET', `/comics/${encodeURIComponent(slug)}`);
export const fetchSeries = (slug: string) => call<{ series: { name: string; slug: string; description: string | null; issueCount: number }; items: ComicCard[] }>('GET', `/comics/series/${encodeURIComponent(slug)}`);
export const fetchCreator = (slug: string) => call<{ creator: { name: string; slug: string; bio: string | null }; items: Array<ComicCard & { roles: CreditRole[] }> }>('GET', `/comics/creators/${encodeURIComponent(slug)}`);
export const fetchManifest = (slug: string) => call<Manifest>('GET', `/comics/${encodeURIComponent(slug)}/read`);
export const pageUrl = (slug: string, n: number, size: 'thumb' | 'std' | 'zoom', token: string) => `${API_ORIGIN}/api/v1/comics/${encodeURIComponent(slug)}/pages/${n}/${size}?t=${encodeURIComponent(token)}`;
export const saveProgress = (slug: string, page: number) => call('POST', `/comics/${encodeURIComponent(slug)}/progress`, { page });
export const addBookmark = (slug: string, page: number) => call('PUT', `/comics/${encodeURIComponent(slug)}/bookmarks`, { page });
export const removeBookmark = (slug: string, page: number) => call('DELETE', `/comics/${encodeURIComponent(slug)}/bookmarks/${page}`);
export const downloadUrl = (slug: string) => `${API_ORIGIN}/api/v1/comics/${encodeURIComponent(slug)}/download`;

export const monthName = (m: number | null) => (m ? new Date(2000, m - 1, 1).toLocaleString('en', { month: 'long' }) : null);
export const issueLabel = (c: Pick<ComicCard, 'series' | 'issueNumber' | 'volume'>) =>
  [c.volume ? `Vol. ${c.volume}` : null, c.issueNumber ? `Issue ${c.issueNumber}` : null].filter(Boolean).join(' · ');
