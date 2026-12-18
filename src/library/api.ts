import { API_ORIGIN } from '../lib/apiOrigin';
import type { Facet, Listing, PublicBook } from './types';

export class NotFoundError extends Error {}

async function get<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  let res: Response;
  try {
    res = await fetch(`${API_ORIGIN}/api/v1${path}${qs ? `?${qs}` : ''}`, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('We could not reach the library. Check your connection and try again.');
  }
  if (res.status === 404) throw new NotFoundError();
  if (!res.ok) throw new Error('The library is having trouble right now. Please try again in a moment.');
  return (await res.json()) as T;
}

export const fetchBooks = (query: { q?: string; category?: string; tag?: string; author?: string; sort?: string; page?: number; pageSize?: number; format?: string; level?: string; language?: string; minPages?: number; maxPages?: number }) =>
  get<Listing>('/books', query);
export const fetchBook = (slug: string) => get<{ book: PublicBook; related: PublicBook[] }>(`/books/${encodeURIComponent(slug)}`);
export const fetchFeatured = () => get<{ items: PublicBook[] }>('/featured');
export const fetchCategories = () => get<{ items: Array<Facet & { description: string | null; parent?: { name: string; slug: string } | null }> }>('/categories');
export const fetchTags = () => get<{ items: Facet[] }>('/tags');
