/**
 * Admin API client. Every request carries the session cookie; state-changing ones also send the
 * CSRF token the server issued. See server/README.md for the security model.
 */

import { API_ORIGIN } from '../lib/apiOrigin';

export { assetUrl } from '../lib/apiOrigin';
const BASE = `${API_ORIGIN}/api/v1/admin`;

export type Role = 'super_admin' | 'librarian' | 'content_editor';
export type Permission =
  | 'books:read'
  | 'books:create'
  | 'books:update'
  | 'books:edit_content'
  | 'books:feature'
  | 'books:delete'
  | 'taxonomy:read'
  | 'taxonomy:manage'
  | 'media:upload'
  | 'media:delete'
  | 'activity:view'
  | 'users:manage'
  | 'visuals:edit'
  | 'visuals:publish'
  | 'homepage:edit'
  | 'homepage:publish'
  | 'settings:manage';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  roleLabel: string;
  twoFactorEnabled: boolean;
  permissions: Permission[];
}

export type BookStatus = 'draft' | 'published' | 'archived' | 'coming_soon';
export type ReadingLevel = 'beginner' | 'intermediate' | 'advanced';
export type BookFormat = 'physical' | 'ebook' | 'audiobook';
export type Availability = 'available' | 'out_of_stock' | 'preorder' | 'coming_soon' | 'unavailable';
export type LinkKind = 'buy' | 'read' | 'listen' | 'other';

export interface BookLink {
  kind: LinkKind;
  label: string;
  url: string;
}
export interface BookFile {
  id: string;
  kind: 'pdf' | 'audio';
  label: string;
  mime: string;
  bytes: number;
  originalName: string | null;
  url: string;
}
export interface Tag {
  id: string;
  name: string;
  slug: string;
  books: number;
}

export interface Book {
  id: string;
  title: string;
  slug: string;
  isbn: string | null;
  shortDescription: string | null;
  description: string | null;
  publisher: string | null;
  pages: number | null;
  publishedYear: number | null;
  language: string;
  rating: number | null;
  readingLevel: ReadingLevel | null;
  formats: BookFormat[];
  price: number | null;
  currency: string;
  availability: Availability;
  metaTitle: string | null;
  metaDescription: string | null;
  status: BookStatus;
  featured: boolean;
  featuredPosition: number | null;
  viewCount: number;
  categoryId: string | null;
  coverMediaId: string | null;
  category: { id: string; name: string; slug: string } | null;
  authors: Array<{ id: string; name: string; slug: string | null }>;
  tags: Array<{ id: string; name: string; slug: string }>;
  links: BookLink[];
  files: BookFile[];
  coverUrl: string | null;
  thumbUrl: string | null;
  updatedByName: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Author {
  id: string;
  name: string;
  slug: string | null;
  bio: string | null;
  books: number;
}
export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  books: number;
}
export interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: 'active' | 'disabled';
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}
export interface ActivityItem {
  id: number;
  action: string;
  summary: string;
  entityType: string | null;
  entityId: string | null;
  createdAt: string;
  userName: string | null;
}
export interface MediaItem {
  id: string;
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
}

export class ApiError extends Error {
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

let csrfToken: string | null = null;
export const setCsrfToken = (token: string | null) => {
  csrfToken = token;
};

async function loadCsrf() {
  const res = await fetch(`${BASE}/auth/csrf`, { credentials: 'include' });
  csrfToken = ((await res.json()) as { csrfToken: string }).csrfToken;
  return csrfToken;
}

type Options = { body?: unknown; form?: FormData; query?: Record<string, string | number | boolean | undefined | null> };

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, opts: Options = {}, retried = false): Promise<T> {
  const qs = opts.query
    ? '?' +
      Object.entries(opts.query)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&')
    : '';
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken ?? (await loadCsrf());
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}${qs === '?' ? '' : qs}`, { method, headers, body, credentials: 'include' });
  } catch {
    throw new ApiError(0, 'network', 'Cannot reach the server. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string; fields?: Record<string, string> };
  if (!res.ok) {
    if (res.status === 403 && data.error === 'invalid_csrf' && !retried) {
      await loadCsrf();
      return api<T>(method, path, opts, true);
    }
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('admin:unauthenticated'));
    throw new ApiError(res.status, data.error ?? 'error', data.message ?? 'Something went wrong.', data.fields);
  }
  return data as T;
}

export const get = <T>(path: string, query?: Options['query']) => api<T>('GET', path, { query });
export const post = <T>(path: string, body?: unknown) => api<T>('POST', path, { body });
export const put = <T>(path: string, body: unknown) => api<T>('PUT', path, { body });
export const patch = <T>(path: string, body: unknown) => api<T>('PATCH', path, { body });
export const del = <T>(path: string) => api<T>('DELETE', path);
