import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, post } from '../api';
import { useAuth } from '../auth';
import { Badge, Button, Card, PageHeader, TextInput, useToast } from '../ui';

export function AccountPage() {
  const { user, refresh } = useAuth();
  const toast = useToast();

  useEffect(() => {
    document.title = 'My account · OpenShelves Admin';
  }, []);

  return (
    <>
      <PageHeader title="My account" description={`${user?.name} · ${user?.email} · ${user?.roleLabel}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <ChangePassword onDone={() => toast('Password changed. Other devices were signed out.')} />
        <TwoFactor enabled={Boolean(user?.twoFactorEnabled)} onChange={refresh} />
      </div>
    </>
  );
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    if (next !== confirm) return setErrors({ confirm: 'The passwords do not match.' });
    setBusy(true);
    try {
      await post('/auth/change-password', { currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      setConfirm('');
      onDone();
    } catch (err) {
      setErrors(err instanceof ApiError ? { ...err.fields, _: err.message } : { _: 'Something went wrong.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card aria-labelledby="pw-heading">
      <h2 id="pw-heading" className="mb-1 text-base font-semibold">
        Change password
      </h2>
      <p className="mb-4 text-xs text-[var(--a-ink2)]">At least 12 characters. Changing it signs you out of other devices.</p>
      <form onSubmit={submit} noValidate className="space-y-4">
        {errors._ && !errors.currentPassword && !errors.newPassword && (
          <p role="alert" className="text-sm font-medium text-[var(--a-bad)]">
            {errors._}
          </p>
        )}
        <TextInput label="Current password" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} error={errors.currentPassword} />
        <TextInput label="New password" type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} error={errors.newPassword} />
        <TextInput label="Confirm new password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
        <Button type="submit" loading={busy} disabled={!current || !next}>
          Change password
        </Button>
      </form>
    </Card>
  );
}

function TwoFactor({ enabled, onChange }: { enabled: boolean; onChange: () => Promise<void> }) {
  const toast = useToast();
  const [step, setStep] = useState<'idle' | 'password' | 'scan' | 'codes' | 'disable'>('idle');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setStep('idle');
    setPassword('');
    setCode('');
    setError('');
  };

  async function start(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await post<{ secret: string; otpauthUri: string }>('/auth/2fa/setup', { password });
      const QR = await import('qrcode'); // loaded only when someone turns this on
      setSetup({ secret: res.secret, qr: await QR.toDataURL(res.otpauthUri, { margin: 1, width: 200 }) });
      setPassword('');
      setStep('scan');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function enable(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await post<{ recoveryCodes: string[] }>('/auth/2fa/enable', { code });
      setCodes(res.recoveryCodes);
      setCode('');
      setStep('codes');
      await onChange();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function disable(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/auth/2fa/disable', { password, code });
      toast('Two-factor authentication is off.');
      reset();
      await onChange();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card aria-labelledby="tf-heading">
      <div className="mb-1 flex items-center gap-2">
        <h2 id="tf-heading" className="text-base font-semibold">
          Two-step verification
        </h2>
        <Badge tone={enabled ? 'green' : 'neutral'}>{enabled ? 'On' : 'Off'}</Badge>
      </div>
      <p className="mb-4 text-xs text-[var(--a-ink2)]">Adds a code from an authenticator app (1Password, Authy, Google Authenticator…) to every sign-in.</p>
      {error && (
        <p role="alert" className="mb-3 text-sm font-medium text-[var(--a-bad)]">
          {error}
        </p>
      )}

      {step === 'idle' && (enabled ? <Button variant="secondary" onClick={() => setStep('disable')}>Turn off…</Button> : <Button onClick={() => setStep('password')}>Set up</Button>)}

      {step === 'password' && (
        <form onSubmit={start} className="space-y-4" noValidate>
          <TextInput label="Confirm your password" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="flex gap-2">
            <Button type="submit" loading={busy} disabled={!password}>Continue</Button>
            <Button variant="secondary" onClick={reset}>Cancel</Button>
          </div>
        </form>
      )}

      {step === 'scan' && setup && (
        <form onSubmit={enable} className="space-y-4" noValidate>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>Scan this code with your authenticator app.</li>
            <li>
              Or type this key in by hand: <code className="break-all rounded bg-[var(--a-sunk-soft)] px-1.5 py-0.5 text-xs">{setup.secret}</code>
            </li>
            <li>Enter the 6-digit code it shows.</li>
          </ol>
          <img src={setup.qr} alt="QR code for your authenticator app" width={200} height={200} className="rounded-xl border border-[var(--a-line)]" />
          <TextInput label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <div className="flex gap-2">
            <Button type="submit" loading={busy} disabled={code.length !== 6}>Turn on</Button>
            <Button variant="secondary" onClick={reset}>Cancel</Button>
          </div>
        </form>
      )}

      {step === 'codes' && (
        <div>
          <p className="text-sm font-medium">Two-step verification is on. Save these recovery codes now.</p>
          <p className="mt-1 text-xs text-[var(--a-ink2)]">Each works once if you lose your device. We cannot show them again.</p>
          <ul className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-[var(--a-sunk-soft)] p-4 font-mono text-sm" aria-label="Recovery codes">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" onClick={() => navigator.clipboard?.writeText(codes.join('\n')).then(() => toast('Copied.'))}>Copy codes</Button>
            <Button onClick={() => { setCodes([]); reset(); }}>I saved them</Button>
          </div>
        </div>
      )}

      {step === 'disable' && (
        <form onSubmit={disable} className="space-y-4" noValidate>
          <TextInput label="Password" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
          <TextInput label="Current 6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <div className="flex gap-2">
            <Button type="submit" variant="danger" loading={busy} disabled={!password || code.length !== 6}>Turn off</Button>
            <Button variant="secondary" onClick={reset}>Cancel</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
