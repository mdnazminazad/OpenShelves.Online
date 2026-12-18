import { call } from './readerAccount';
import type { PublicBook } from '../library/types';

export interface SuggestGroup {
  label: string;
  items: Array<{ text: string; href: string; hint?: string }>;
}
export const suggest = (q: string, scope: 'books' | 'comics') => call<{ groups: SuggestGroup[] }>('GET', '/search/suggest', undefined, { q, scope });

export interface BookFacets {
  languages: string[];
  formats: Array<'physical' | 'ebook' | 'audiobook'>;
  levels: Array<'beginner' | 'intermediate' | 'advanced'>;
  maxPages: number;
}
export const fetchBookFacets = () => call<BookFacets>('GET', '/books/facets');

// ── reviews ──
export interface ReviewItem {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  by: string;
  createdAt: string;
  mine: boolean;
}
export interface ReviewData {
  summary: { average: number | null; count: number; distribution: number[] };
  items: ReviewItem[];
  mine: { rating: number; title: string | null; body: string | null; status: 'published' | 'hidden' } | null;
}
export type ReviewKind = 'books' | 'comics';
export const fetchReviews = (kind: ReviewKind, slug: string) => call<ReviewData>('GET', `/${kind}/${encodeURIComponent(slug)}/reviews`);
export const saveReview = (kind: ReviewKind, slug: string, body: { rating: number; title?: string | null; body?: string | null }) => call('PUT', `/${kind}/${encodeURIComponent(slug)}/reviews/mine`, body);
export const deleteReview = (kind: ReviewKind, slug: string) => call('DELETE', `/${kind}/${encodeURIComponent(slug)}/reviews/mine`);
export const reportReview = (id: string) => call('POST', `/reviews/${encodeURIComponent(id)}/report`, {});

// ── waitlist ──
export const notifyMe = (body: { email: string; bookSlug?: string; seriesSlug?: string; newsletter?: boolean; website?: string }) => call('POST', '/notify', body);

// ── collections ──
export interface CollectionCard {
  slug: string;
  title: string;
  intro: string | null;
  by: string;
  count: number;
  covers: Array<string | null>;
}
export interface CollectionItem {
  id: string;
  kind: 'book' | 'comic';
  note: string | null;
  book?: PublicBook;
  comic?: { id: string; slug: string; title: string; issueNumber: string | null; coverThumbUrl: string | null; series: { name: string; slug: string } | null };
}
export interface CollectionDetail {
  collection: { id: string; slug: string; title: string; intro: string | null; status: 'draft' | 'published' | 'hidden'; by: string; mine: boolean; updatedAt: string };
  items: CollectionItem[];
}
export const fetchCollections = () => call<{ items: CollectionCard[] }>('GET', '/collections');
export const fetchCollection = (slug: string) => call<CollectionDetail>('GET', `/collections/${encodeURIComponent(slug)}`);

export interface MyCollection {
  id: string;
  slug: string;
  title: string;
  intro: string | null;
  status: 'draft' | 'published' | 'hidden';
  bookIds: string[];
  comicIds: string[];
}
export const fetchMyCollections = () => call<{ items: MyCollection[] }>('GET', '/account/collections');
export const createMyCollection = (title: string, intro?: string) => call<{ id: string }>('POST', '/account/collections', { title, intro: intro || null });
export const updateMyCollection = (id: string, body: { title?: string; intro?: string | null; status?: 'draft' | 'published' }) => call('PATCH', `/account/collections/${id}`, body);
export const deleteMyCollection = (id: string) => call('DELETE', `/account/collections/${id}`);
export const addToMyCollection = (id: string, item: { bookId?: string; comicId?: string }) => call('PUT', `/account/collections/${id}/items`, item);
export const removeFromMyCollection = (id: string, itemId: string) => call('DELETE', `/account/collections/${id}/items/${itemId}`);
