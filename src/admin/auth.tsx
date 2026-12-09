import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, get, post, setCsrfToken, type AdminUser, type Permission } from './api';

type State =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'two_factor' }
  | { status: 'ready'; user: AdminUser };

interface AuthValue {
  state: State;
  user: AdminUser | null;
  can: (permission: Permission) => boolean;
  login: (email: string, password: string) => Promise<'ok' | 'two_factor'>;
  verifyTwoFactor: (code: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

type SessionResponse = { status: 'ok'; user: AdminUser; csrfToken?: string } | { status: 'two_factor_required'; csrfToken?: string };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  const apply = useCallback((res: SessionResponse) => {
    if (res.csrfToken) setCsrfToken(res.csrfToken);
    if (res.status === 'ok') {
      setState({ status: 'ready', user: res.user });
      return 'ok' as const;
    }
    setState({ status: 'two_factor' });
    return 'two_factor' as const;
  }, []);

  const refresh = useCallback(async () => {
    try {
      apply(await get<SessionResponse>('/auth/me'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setState({ status: 'anonymous' });
      else throw err;
    }
  }, [apply]);

  useEffect(() => {
    refresh().catch(() => setState({ status: 'anonymous' }));
    const onExpired = () => setState({ status: 'anonymous' });
    window.addEventListener('admin:unauthenticated', onExpired);
    return () => window.removeEventListener('admin:unauthenticated', onExpired);
  }, [refresh]);

  const value = useMemo<AuthValue>(
    () => ({
      state,
      user: state.status === 'ready' ? state.user : null,
      can: (p) => state.status === 'ready' && state.user.permissions.includes(p),
      login: async (email, password) => apply(await post<SessionResponse>('/auth/login', { email, password })),
      verifyTwoFactor: async (code) => {
        apply(await post<SessionResponse>('/auth/2fa/verify', { code }));
      },
      logout: async () => {
        await post('/auth/logout').catch(() => undefined);
        setCsrfToken(null);
        setState({ status: 'anonymous' });
      },
      refresh,
    }),
    [state, apply, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
