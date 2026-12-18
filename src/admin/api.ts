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
  | 'comics:read'
  | 'comics:create'
  | 'comics:update'
  | 'comics:publish'
  | 'comics:delete'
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
  appEnv: 'development' | 'staging' | 'production';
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
  sourceDocument: { id: string; name: string; bytes: number; hasSource: boolean; needsReview: boolean } | null;
  createdAt: string;
  updatedAt: string;
}

export type DocumentStatus = 'queued' | 'extracting' | 'analyzing' | 'generating_cover' | 'ready' | 'failed';
export type Confidence = 'high' | 'medium' | 'low';
export interface Detected<T> {
  value: T;
  source: string;
  confidence: Confidence;
  note?: string;
}
export interface DocumentResult {
  title?: Detected<string>;
  authors?: Detected<Array<{ name: string; authorId: string | null }>>;
  isbn?: Detected<string> & { alternatives?: string[] };
  language?: Detected<string>;
  publishedYear?: Detected<number>;
  pages?: Detected<number>;
  category?: Detected<{ id: string; name: string }> & { alternatives?: string[] };
  description?: Detected<string> & { method: 'ai' | 'rules' };
  themes?: string[];
  cover?: { source: 'pdf' | 'generated'; reason: string };
  missing: string[];
  lowConfidence: string[];
  warnings: string[];
  isbnTakenBy?: { id: string; title: string } | null;
}
export interface DocumentItem {
  id: string;
  status: DocumentStatus;
  originalName: string;
  bytes: number;
  pageCount: number | null;
  error: string | null;
  result: DocumentResult | null;
  coverUrl: string | null;
  coverMediaId: string | null;
  bookId: string | null;
  bookTitle: string | null;
  bookStatus: string | null;
  reviewedAt: string | null;
  hasSource: boolean;
  createdAt: string;
  finishedAt: string | null;
  duplicateOf: { id: string; bookId: string | null; name: string } | null;
}
export interface DocumentList extends Paged<DocumentItem> {
  counts: { processing: number; needs_review: number; failed: number; created: number };
  limits: { maxMb: number; maxPages: number; maxFiles: number };
}

/** Uploads one file with progress (fetch cannot report upload progress, XHR can). */
export function uploadFile<T>(path: string, file: File, onProgress: (fraction: number) => void): { promise: Promise<T>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = (async () => {
    const send = (token: string) =>
      new Promise<{ status: number; data: { error?: string; message?: string; fields?: Record<string, string> } }>((resolve, reject) => {
        xhr.open('POST', `${BASE}${path}`);
        xhr.withCredentials = true;
        xhr.setRequestHeader('X-CSRF-Token', token);
        xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
        xhr.onload = () => {
          let data = {};
          try {
            data = JSON.parse(xhr.responseText);
          } catch {
            /* not JSON */
          }
          resolve({ status: xhr.status, data });
        };
        xhr.onerror = () => reject(new ApiError(0, 'network', 'The upload was interrupted. Check your connection and retry.'));
        xhr.onabort = () => reject(new ApiError(0, 'aborted', 'Upload cancelled.'));
        const fd = new FormData();
        fd.append('file', file);
        xhr.send(fd);
      });
    let res = await send(csrfToken ?? (await loadCsrf()));
    if (res.status === 403 && res.data.error === 'invalid_csrf') res = await send(await loadCsrf());
    if (res.status >= 400) throw new ApiError(res.status, res.data.error ?? 'error', res.data.message ?? 'The upload failed.', res.data.fields);
    return res.data as T;
  })();
  return { promise, abort: () => xhr.abort() };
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
  /** null on a top-level category; absent when the server is older than sub-categories */
  parentId?: string | null;
}

/** "Fiction › Mystery" for a sub-category, the plain name otherwise */
export const categoryLabel = (c: Category, all: Category[]) => {
  const parent = c.parentId ? all.find((p) => p.id === c.parentId) : undefined;
  return parent ? `${parent.name} › ${c.name}` : c.name;
};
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
export interface ErrorEntry {
  id: number;
  createdAt: string;
  requestId: string | null;
  method: string | null;
  route: string | null;
  statusCode: number | null;
  message: string;
  stack: string | null;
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
  let res: Response;
  try {
    res = await fetch(`${BASE}/auth/csrf`, { credentials: 'include' });
  } catch {
    throw new ApiError(0, 'network', 'Cannot reach the server. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => ({}))) as { csrfToken?: string; error?: string; message?: string };
  if (!res.ok || !data.csrfToken) {
    const fallback =
      res.status === 404
        ? 'Admin API endpoint was not found (404). Make sure the OpenShelves API server is deployed and running.'
        : 'Something went wrong.';
    throw new ApiError(res.status, data.error ?? 'error', data.message ?? fallback);
  }
  csrfToken = data.csrfToken;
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
