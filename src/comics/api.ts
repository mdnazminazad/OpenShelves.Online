import { useSyncExternalStore } from 'react';
import { API_ORIGIN } from '../lib/apiOrigin';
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

export class ApiFail extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

// ───────────── the visitor's account ─────────────

export interface ReaderUser {
  id: string;
  email: string;
  name: string;
}
interface AccountState {
  ready: boolean;
  user: ReaderUser | null;
}
let account: AccountState = { ready: false, user: null };
let csrf: string | null = null;
const listeners = new Set<() => void>();
const setAccount = (next: AccountState) => {
  account = next;
  listeners.forEach((l) => l());
};

async function raw(method: string, path: string, body?: unknown, token?: string | null): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && token) headers['X-CSRF-Token'] = token;
  try {
    return await fetch(`${API_ORIGIN}/api/v1${path}`, { method, headers, credentials: 'include', body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiFail(0, 'network', 'We could not reach the site. Check your connection and try again.');
  }
}

/** who is signed in, and the token that state-changing requests must send back */
export async function loadAccount(): Promise<AccountState> {
  const res = await raw('GET', '/account/me');
  const data = (await res.json().catch(() => ({}))) as { user?: ReaderUser | null; csrfToken?: string };
  csrf = data.csrfToken ?? csrf;
  setAccount({ ready: true, user: data.user ?? null });
  return account;
}

export async function call<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, query: Record<string, string | number | undefined> = {}, retried = false): Promise<T> {
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  if (method !== 'GET' && !csrf) await loadAccount();
  const res = await raw(method, `${path}${qs ? `?${qs}` : ''}`, body, csrf);
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string; fields?: Record<string, string>; csrfToken?: string };
  if (!res.ok) {
    if (res.status === 403 && data.error === 'invalid_csrf' && !retried) {
      await loadAccount();
      return call<T>(method, path, body, query, true);
    }
    throw new ApiFail(res.status, data.error ?? 'error', data.message ?? 'Something went wrong. Please try again.', data.fields);
  }
  return data as T;
}

export const useReader = () => {
  const state = useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => account,
  );
  return state;
};

async function authenticate(path: '/account/login' | '/account/register', body: unknown) {
  const data = await call<{ user: ReaderUser; csrfToken: string }>('POST', path, body);
  csrf = data.csrfToken;
  setAccount({ ready: true, user: data.user });
  return data.user;
}
export const signIn = (email: string, password: string) => authenticate('/account/login', { email, password });
export const register = (name: string, email: string, password: string) => authenticate('/account/register', { name, email, password });
export async function signOut() {
  await call('POST', '/account/logout', {});
  csrf = null;
  setAccount({ ready: true, user: null });
  await loadAccount();
}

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
