import type { FastifyInstance } from 'fastify';

export const ORIGIN = 'http://localhost:3000';

type Res = { status: number; body: any; headers: Record<string, any> };

/** a browser stand-in: keeps cookies, echoes the CSRF token, sends an allowed Origin */
export function client(app: FastifyInstance, ip: string) {
  const jar = new Map<string, string>();
  let csrf = '';
  const absorb = (headers: Record<string, any>) => {
    const raw = headers['set-cookie'];
    for (const c of Array.isArray(raw) ? raw : raw ? [raw] : []) {
      const [pair, ...attrs] = String(c).split(';');
      const [name, value] = pair!.split('=');
      if (attrs.some((a) => /max-age=0/i.test(a)) || value === '') jar.delete(name!);
      else jar.set(name!, value!);
    }
  };
  const call = async (method: string, url: string, payload?: unknown, extra: { raw?: Buffer; contentType?: string } = {}): Promise<Res> => {
    const headers: Record<string, string> = { origin: ORIGIN, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (csrf) headers['x-csrf-token'] = csrf;
    if (extra.contentType) headers['content-type'] = extra.contentType;
    const res = await app.inject({ method: method as 'GET', url: `/api/v1/admin${url}`, headers, remoteAddress: ip, payload: (extra.raw ?? payload) as never });
    absorb(res.headers);
    let body: any = null;
    try {
      body = res.json();
    } catch {
      /* not JSON */
    }
    if (body?.csrfToken) csrf = body.csrfToken;
    return { status: res.statusCode, body, headers: res.headers };
  };
  return {
    call,
    /** the cookies this stand-in holds, as a Cookie header (to use the same session on the public API) */
    cookie: () => [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
    get: (u: string) => call('GET', u),
    post: (u: string, b?: unknown) => call('POST', u, b ?? {}),
    patch: (u: string, b: unknown) => call('PATCH', u, b),
    del: (u: string) => call('DELETE', u),
    async start() {
      await call('GET', '/auth/csrf');
    },
    async login(email: string, password: string) {
      await this.start();
      return call('POST', '/auth/login', { email, password });
    },
  };
}


