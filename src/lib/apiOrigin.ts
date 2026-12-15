/**
 * Where the OpenShelves API lives. In development leave VITE_API_URL empty: Vite proxies /api to the
 * local API. In production set it to the API's origin, e.g. https://api.openshelves.online
 * (VITE_ADMIN_API_URL is still read, for setups made before the public pages existed).
 */
export const API_ORIGIN = (
  ((import.meta.env.VITE_API_URL as string | undefined) || (import.meta.env.VITE_ADMIN_API_URL as string | undefined) || '') as string
).replace(/\/$/, '');

/** Turns a server-relative path (such as a cover image) into a full URL */
export const assetUrl = (path: string | null | undefined) => (path ? `${API_ORIGIN}${path}` : null);
