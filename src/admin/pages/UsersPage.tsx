import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, get, patch, post, type Role, type StaffUser } from '../api';
import { useAuth } from '../auth';
import { Badge, Button, Card, ConfirmDialog, ErrorNotice, Loading, PageHeader, SelectInput, TextInput, formatDateTime, useLoad, useToast } from '../ui';

const ROLE_OPTIONS: Array<{ value: Role; label: string; hint: string }> = [
  { value: 'super_admin', label: 'Super Admin', hint: 'Everything, including staff and roles' },
  { value: 'librarian', label: 'Librarian', hint: 'Books, authors, categories and media' },
  { value: 'content_editor', label: 'Content Editor', hint: 'Descriptions, covers and featuring' },
];
const roleLabel = (r: Role) => ROLE_OPTIONS.find((o) => o.value === r)!.label;

export function UsersPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  const list = useLoad(() => get<{ items: StaffUser[] }>('/users'), []);
  const [form, setForm] = useState({ name: '', email: '', role: 'librarian' as Role });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ user: StaffUser; action: 'disable' | 'reset2fa' } | null>(null);

  useEffect(() => {
    document.title = 'Staff · OpenShelves Admin';
  }, []);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await post('/users', form);
      toast(`Invitation sent to ${form.email}.`);
      setForm({ name: '', email: '', role: 'librarian' });
      list.reload();
    } catch (err) {
      if (err instanceof ApiError) setErrors({ ...err.fields, _: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function run(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn();
      toast(ok);
      list.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Something went wrong.', 'error');
    }
  }

  async function confirmed() {
    if (!confirm) return;
    setBusy(true);
    const { user, action } = confirm;
    await run(
      () => (action === 'disable' ? patch(`/users/${user.id}`, { status: 'disabled' }) : post(`/users/${user.id}/reset-2fa`)),
      action === 'disable' ? `${user.name} was disabled and signed out.` : `Two-factor authentication was reset for ${user.name}.`,
    );
    setBusy(false);
    setConfirm(null);
  }

  return (
    <>
      <PageHeader title="Staff" description="Everyone who can sign in to the admin area. New people get an email to choose their own password." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {list.error ? <ErrorNotice error={list.error} onRetry={list.reload} /> : null}
          {list.loading && !list.data ? <Loading /> : null}
          {list.data && (
            <div className="overflow-x-auto rounded-2xl bg-white adm-clay-sm">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <caption className="sr-only">Staff accounts</caption>
                <thead className="border-b border-[var(--a-line)] text-xs uppercase tracking-wide text-[var(--a-ink2)]">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">Person</th>
                    <th scope="col" className="px-4 py-3 font-medium">Role</th>
                    <th scope="col" className="px-4 py-3 font-medium">Security</th>
                    <th scope="col" className="px-4 py-3 font-medium">Last sign-in</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--a-line)]">
                  {list.data.items.map((u) => {
                    const self = u.id === me?.id;
                    return (
                      <tr key={u.id} className={u.status === 'disabled' ? 'opacity-60' : undefined}>
                        <th scope="row" className="px-4 py-3 font-medium">
                          {u.name} {self && <Badge tone="blue">You</Badge>}
                          <span className="block text-xs font-normal text-[var(--a-ink2)]">{u.email}</span>
                        </th>
                        <td className="px-4 py-3">
                          <label className="sr-only" htmlFor={`role-${u.id}`}>
                            Role for {u.name}
                          </label>
                          <select
                            id={`role-${u.id}`}
                            value={u.role}
                            disabled={self}
                            onChange={(e) => run(() => patch(`/users/${u.id}`, { role: e.target.value }), `${u.name} is now ${roleLabel(e.target.value as Role)}.`)}
                            className="rounded-lg border border-[var(--a-line)] bg-white px-2 py-1.5 text-sm disabled:bg-[var(--a-sunk-soft)]"
                          >
                            {ROLE_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={u.twoFactorEnabled ? 'green' : 'neutral'}>{u.twoFactorEnabled ? '2FA on' : '2FA off'}</Badge>{' '}
                          {u.status === 'disabled' && <Badge tone="red">Disabled</Badge>}
                        </td>
                        <td className="px-4 py-3 text-[var(--a-ink2)]">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never'}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap justify-end gap-1">
                            {u.status === 'active' ? (
                              <>
                                <Button variant="ghost" className="px-3 py-1.5" aria-label={`Send ${u.name} a password link`} onClick={() => run(() => post(`/users/${u.id}/send-reset`), `Password link sent to ${u.email}.`)}>
                                  Send link
                                </Button>
                                {u.twoFactorEnabled && (
                                  <Button variant="ghost" className="px-3 py-1.5" aria-label={`Reset two-factor for ${u.name}`} onClick={() => setConfirm({ user: u, action: 'reset2fa' })}>
                                    Reset 2FA
                                  </Button>
                                )}
                                {!self && (
                                  <Button variant="ghost" className="px-3 py-1.5 text-[var(--a-bad)]" aria-label={`Disable ${u.name}`} onClick={() => setConfirm({ user: u, action: 'disable' })}>
                                    Disable
                                  </Button>
                                )}
                              </>
                            ) : (
                              <Button variant="ghost" className="px-3 py-1.5" aria-label={`Enable ${u.name}`} onClick={() => run(() => patch(`/users/${u.id}`, { status: 'active' }), `${u.name} was enabled.`)}>
                                Enable
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <Card aria-labelledby="invite" className="h-fit">
          <h2 id="invite" className="mb-4 text-base font-semibold">
            Invite someone
          </h2>
          <form onSubmit={invite} noValidate className="space-y-4">
            {errors._ && !errors.email && !errors.name && (
              <p role="alert" className="text-sm font-medium text-[var(--a-bad)]">
                {errors._}
              </p>
            )}
            <TextInput label="Full name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} autoComplete="off" />
            <TextInput label="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={errors.email} autoComplete="off" />
            <SelectInput label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} hint={ROLE_OPTIONS.find((o) => o.value === form.role)?.hint}>
              {ROLE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SelectInput>
            <Button type="submit" loading={busy} disabled={!form.name.trim() || !form.email.trim()}>
              Send invitation
            </Button>
          </form>
        </Card>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.action === 'disable' ? `Disable ${confirm.user.name}?` : `Reset two-factor for ${confirm?.user.name}?`}
        confirmLabel={confirm?.action === 'disable' ? 'Disable account' : 'Reset 2FA'}
        danger
        busy={busy}
        onConfirm={confirmed}
        onClose={() => !busy && setConfirm(null)}
      >
        <p>
          {confirm?.action === 'disable'
            ? 'They will be signed out everywhere and will not be able to sign in until you enable the account again.'
            : 'They will be signed out and can sign in with just their password until they set up an authenticator again. Only do this after confirming who they are.'}
        </p>
      </ConfirmDialog>
    </>
  );
}
