import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, post } from '../api';
import { useAuth } from '../auth';
import { Link, navigate, useLocation } from '../router';
import { Button, TextInput } from '../ui';

export function Brand({ light }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight">
      <span aria-hidden="true" className={light ? 'grid h-8 w-8 place-items-center rounded-lg bg-white text-black' : 'grid h-8 w-8 place-items-center rounded-lg bg-[#1d1d1f] text-white'}>
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
          <path d="M6 3h9a3 3 0 0 1 3 3v15l-7.5-3.5L3 21V6a3 3 0 0 1 3-3z" />
        </svg>
      </span>
      booknest <span className="text-sm font-normal text-[#6e6e73]">admin</span>
    </span>
  );
}

function AuthShell({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · BookNest Admin`;
  }, [title]);
  return (
    <main className="grid min-h-screen place-items-center bg-[#f5f5f7] px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <Link to="/" aria-label="BookNest home">
            <Brand />
          </Link>
        </div>
        <div className="rounded-3xl bg-white p-7 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_20px_50px_rgba(29,29,31,0.08)] sm:p-9">
          <h1 className="text-2xl font-semibold tracking-tight text-[#1d1d1f]">{title}</h1>
          {intro && <p className="mt-1.5 text-sm text-[#6e6e73]">{intro}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </main>
  );
}

const Alert = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="mb-4 rounded-xl border border-[#f1b8b4] bg-[#fdf0ef] px-4 py-3 text-sm text-[#8c1d18]">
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
          <button type="button" className="mt-4 w-full cursor-pointer text-center text-sm text-[#6e6e73] underline" onClick={() => window.location.reload()}>
            Start again
          </button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Sign in" intro="Administrator access for the BookNest library.">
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
          <Link to="/admin/forgot-password" className="text-[#0a58ca] underline">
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
        <div role="status" className="rounded-xl bg-[#eef6ee] px-4 py-3 text-sm text-[#14532d]">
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
        <Link to="/admin/login" className="text-[#0a58ca] underline">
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
        <Link to="/admin/forgot-password" className="text-sm text-[#0a58ca] underline">
          Request a reset link
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" intro="Use at least 12 characters. A passphrase of a few words works well.">
      {done ? (
        <div role="status">
          <p className="rounded-xl bg-[#eef6ee] px-4 py-3 text-sm text-[#14532d]">Your password has been changed and all other sessions were signed out.</p>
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
