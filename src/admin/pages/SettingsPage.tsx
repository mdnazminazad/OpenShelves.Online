import { useEffect, useState } from 'react';
import { ApiError, api, get } from '../api';
import { Card, ErrorNotice, Loading, PageHeader, useLoad, useToast } from '../ui';

export function SettingsPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => get<{ softDelete: boolean }>('/settings'), []);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    document.title = 'Settings · OpenShelves Admin';
  }, []);

  async function change(softDelete: boolean) {
    setBusy(true);
    try {
      await api('PUT', '/settings', { body: { softDelete } });
      toast(softDelete ? 'Deleted books now go to the trash.' : 'Deleting a book now erases it for good.');
      reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not save.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Settings" description="Switches that affect the whole library." />
      {error ? <ErrorNotice error={error} onRetry={reload} /> : null}
      {loading && !data ? <Loading /> : null}
      {data && (
        <Card aria-labelledby="soft" className="max-w-2xl">
          <h2 id="soft" className="text-base font-semibold">
            Deleting books
          </h2>
          <label className="mt-4 flex cursor-pointer items-start gap-3">
            <input type="checkbox" role="switch" className="mt-1 h-5 w-5" checked={data.softDelete} disabled={busy} onChange={(e) => change(e.target.checked)} />
            <span>
              <span className="font-medium">Move deleted books to the trash (recommended)</span>
              <span className="mt-1 block text-sm text-[var(--a-ink2)]">
                A deleted book disappears from the public site immediately, but can be restored from the Trash tab. With this off, deleting a book erases it, its cover and its sample files for good. Books already in the trash stay there until you delete them forever.
              </span>
            </span>
          </label>
        </Card>
      )}
    </>
  );
}
