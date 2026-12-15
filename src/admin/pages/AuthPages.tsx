import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, post } from '../api';
import { useAuth } from '../auth';
import { Link, navigate, useLocation } from '../router';
import { Button, TextInput } from '../ui';

export function Brand() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span aria-hidden="true" className="adm-mark">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
          <path d="M6 3h9a3 3 0 0 1 3 3v15l-7.5-3.5L3 21V6a3 3 0 0 1 3-3z" />
        </svg>
      </span>
      <span className="text-[1.2rem] font-medium tracking-tight" style={{ fontFamily: "'Outfit', system-ui, sans-serif" }}>
        openshelves
      </span>
      <span className="hidden sm:inline-flex">
        <span className="adm-badge !px-2.5 !py-0.5 !text-[0.62rem] uppercase !tracking-wider">admin</span>
      </span>
    </span>
  );
}
function AuthShell({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · OpenShelves Admin`;
  }, [title]);
  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-7 flex justify-center">
          <Link to="/" aria-label="OpenShelves home">
            <Brand />
          </Link>
        </div>
        <div className="adm-plate p-7 sm:p-10" style={{ borderRadius: 34 }}>
          <h1 className="text-[2rem] leading-[1.1]">{title}</h1>
          {intro && <p className="mt-2.5 text-[0.95rem] text-[var(--a-ink2)]">{intro}</p>}
          <div className="mt-7">{children}</div>
        </div>
        <p className="mt-5 text-center text-[0.7rem] text-[var(--a-ink2)]">
          Look inspired by Celadon, a free template by{' '}
          <a href="https://templatemo.com" target="_blank" rel="nofollow noopener" className="underline">
            TemplateMo
          </a>
          .
        </p>
      </div>
    </main>
  );
}

const Alert = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="mb-4 rounded-xl border border-[var(--a-bad-line)] bg-[var(--a-bad-bg)] px-4 py-3 text-sm text-[var(--a-bad)]">
    {children}
  </div>
);

export function LoginPage() {
  const { state, login, verifyTwoFactor } = useAuth();
  const { search } = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const next = search.get('next');

  useEffect(() => {
    if (state.status === 'ready') navigate(next && next.startsWith('/admin') ? next : '/admin', { replace: true });
  }, [state.status, next]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (state.status === 'two_factor') await verifyTwoFactor(code);
      else await login(email, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      if (err instanceof ApiError && (err.code === 'too_many_attempts' || err.code === 'unauthenticated')) setCode('');
    } finally {
      setBusy(false);
    }
  }

  if (state.status === 'two_factor') {
    return (
      <AuthShell title="Two-step verification" intro="Enter the 6-digit code from your authenticator app, or one of your recovery codes.">
        <form onSubmit={submit} noValidate>
          {error && <Alert>{error}</Alert>}
          <TextInput
            label="Verification code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="one-time-code"
            inputMode="text"
            autoFocus
            required
            hint="Lost your device? Use a recovery code like abcd-1234."
          />
          <Button type="submit" loading={busy} className="mt-5 w-full">
            Verify and sign in
          </Button>
          <button type="button" className="mt-4 w-full cursor-pointer text-center text-sm text-[var(--a-ink2)] underline" onClick={() => window.location.reload()}>
            Start again
          </button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Sign in" intro="Administrator access for the OpenShelves library.">
      <form onSubmit={submit} noValidate>
        {error && <Alert>{error}</Alert>}
        <div className="space-y-4">
          <TextInput label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoFocus required />
          <TextInput label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </div>
        <Button type="submit" loading={busy} className="mt-5 w-full">
          Sign in
        </Button>
        <p className="mt-4 text-center text-sm">
          <Link to="/admin/forgot-password" className="text-[var(--a-jade-ink)] underline">
            Forgot your password?
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/auth/forgot-password', { email });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Reset your password" intro="Enter your email and we will send you a link to choose a new password.">
      {sent ? (
        <div role="status" className="rounded-xl bg-[var(--a-ok-bg)] px-4 py-3 text-sm text-[var(--a-ok)]">
          If that email belongs to an administrator, a reset link is on its way. It works once and expires in an hour.
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          {error && <Alert>{error}</Alert>}
          <TextInput label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus required />
          <Button type="submit" loading={busy} className="mt-5 w-full">
            Send reset link
          </Button>
        </form>
      )}
      <p className="mt-5 text-center text-sm">
        <Link to="/admin/login" className="text-[var(--a-jade-ink)] underline">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const { search } = useLocation();
  const token = search.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setFieldError('');
    if (password !== confirm) return setFieldError('The passwords do not match.');
    setBusy(true);
    try {
      await post('/auth/reset-password', { token, password });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.fields.password) setFieldError(err.fields.password);
      else setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthShell title="Reset link missing">
        <Alert>This page needs the link from your email. Request a new one.</Alert>
        <Link to="/admin/forgot-password" className="text-sm text-[var(--a-jade-ink)] underline">
          Request a reset link
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" intro="Use at least 12 characters. A passphrase of a few words works well.">
      {done ? (
        <div role="status">
          <p className="rounded-xl bg-[var(--a-ok-bg)] px-4 py-3 text-sm text-[var(--a-ok)]">Your password has been changed and all other sessions were signed out.</p>
          <Button className="mt-5 w-full" onClick={() => navigate('/admin/login')}>
            Sign in
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          {error && <Alert>{error}</Alert>}
          <div className="space-y-4">
            <TextInput label="New password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" autoFocus required error={fieldError} />
            <TextInput label="Confirm new password" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
          </div>
          <Button type="submit" loading={busy} className="mt-5 w-full">
            Change password
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
