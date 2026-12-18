import { useSyncExternalStore } from 'react';
import { API_ORIGIN } from './apiOrigin';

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

export interface ReaderUser {
  id: string;
  email: string;
  name: string;
}

export type ShelfStatus = 'want_to_read' | 'reading' | 'finished';
export type SubscriptionStatus = 'active' | 'paused' | 'cancelled';

export interface ShelfBook {
  bookId: string;
  slug: string;
  title: string;
  status: ShelfStatus;
  updatedAt: string;
  thumbUrl: string | null;
  authors: string[];
}

export interface ReaderSubscription {
  id: string;
  readerId: string;
  planId: string;
  billingCycle: 'monthly' | 'annual';
  status: SubscriptionStatus;
  genres: string[] | null;
  readingGoal: string | null;
  selectedBookIds: string[] | null;
  shippingName: string;
  shippingStreet: string;
  shippingCity: string;
  shippingCountry: string;
  shippingPostalCode: string;
  nextShipmentDate: string;
  createdAt: string;
  updatedAt: string;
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
    return await fetch(`${API_ORIGIN}/api/v1${path}`, {
      method,
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFail(0, 'network', 'We could not reach the site. Check your connection and try again.');
  }
}

/** Loads the current reader session and CSRF token (works for signed-out visitors too). */
export async function loadAccount(): Promise<AccountState> {
  const res = await raw('GET', '/account/me');
  const data = (await res.json().catch(() => ({}))) as { user?: ReaderUser | null; csrfToken?: string };
  csrf = data.csrfToken ?? csrf;
  setAccount({ ready: true, user: data.user ?? null });
  return account;
}

export async function call<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  query: Record<string, string | number | undefined> = {},
  retried = false,
): Promise<T> {
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  if (method !== 'GET' && !csrf) await loadAccount();
  const res = await raw(method, `${path}${qs ? `?${qs}` : ''}`, body, csrf);
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    fields?: Record<string, string>;
    csrfToken?: string;
  };
  if (!res.ok) {
    if (res.status === 403 && data.error === 'invalid_csrf' && !retried) {
      await loadAccount();
      return call<T>(method, path, body, query, true);
    }
    throw new ApiFail(res.status, data.error ?? 'error', data.message ?? 'Something went wrong. Please try again.', data.fields);
  }
  return data as T;
}

export const useReader = () =>
  useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => account,
  );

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

export const fetchShelf = () => call<{ shelf: ShelfBook[]; subscription: ReaderSubscription | null }>('GET', '/account/shelf');
export const saveToShelf = (bookId: string, status: ShelfStatus) =>
  call<{ ok: true; bookId: string; status: ShelfStatus }>('PUT', `/account/shelf/${encodeURIComponent(bookId)}`, { status });
export const removeFromShelf = (bookId: string) => call<{ ok: true }>('DELETE', `/account/shelf/${encodeURIComponent(bookId)}`);

export const createReaderSubscription = (payload: {
  planId: string;
  billingCycle: 'monthly' | 'annual';
  genres?: string[];
  readingGoal?: string;
  selectedBookIds?: string[];
  shippingAddress: { fullName: string; street: string; city: string; country: string; postalCode: string };
}) => call<{ subscription: ReaderSubscription }>('POST', '/account/subscriptions', payload);

export const updateReaderSubscriptionStatus = (id: string, status: SubscriptionStatus) =>
  call<{ subscription: ReaderSubscription }>('PATCH', `/account/subscriptions/${encodeURIComponent(id)}`, { status });
