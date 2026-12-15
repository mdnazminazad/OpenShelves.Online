import { useEffect, useState } from 'react';
import { ApiError, api, get, type ErrorEntry, type Paged } from '../api';
import { Button, ConfirmDialog, EmptyState, ErrorNotice, Loading, PageHeader, Pager, formatDateTime, useLoad, useToast } from '../ui';

const PAGE_SIZE = 20;

/** Server errors, so a problem can be traced without access to the server. Super Admin only. */
export function SystemPage() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const list = useLoad(() => get<Paged<ErrorEntry>>('/system/errors', { page, pageSize: PAGE_SIZE }), [page]);

  useEffect(() => {
    document.title = 'Error log · OpenShelves Admin';
  }, []);

  async function clear() {
    try {
      await api('DELETE', '/system/errors');
      toast('Error log cleared.');
      setConfirm(false);
      setPage(1);
      list.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not clear the log.', 'error');
    }
  }

  return (
    <>
      <PageHeader
        title="Error log"
        description="Server errors, newest first. Each has a request ID that also appears in the API's own log. Entries are removed after the retention period."
        actions={
          <Button variant="secondary" disabled={!list.data?.total} onClick={() => setConfirm(true)}>
            Clear log
          </Button>
        }
      />
      {list.error ? <ErrorNotice error={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.data ? <Loading /> : null}
      {list.data && list.data.items.length === 0 && <EmptyState title="No errors recorded">When something goes wrong on the server it will appear here.</EmptyState>}
      {list.data && list.data.items.length > 0 && (
        <>
          <ul className="space-y-2">
            {list.data.items.map((e) => (
              <li key={e.id} className="rounded-2xl bg-white p-4 adm-clay-sm">
                <button type="button" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id} className="flex w-full cursor-pointer flex-wrap items-baseline justify-between gap-2 text-left">
                  <span className="min-w-0">
                    <span className="font-medium text-[var(--a-bad)]">{e.message}</span>
                    <span className="block text-xs text-[var(--a-ink2)]">
                      {e.method} {e.route ?? ''} {e.statusCode ? `· ${e.statusCode}` : ''}
                    </span>
                  </span>
                  <time dateTime={e.createdAt} className="text-xs text-[var(--a-ink2)]">
                    {formatDateTime(e.createdAt)}
                  </time>
                </button>
                {open === e.id && (
                  <div className="mt-3 border-t border-[var(--a-line)] pt-3 text-xs">
                    {e.requestId && (
                      <p className="mb-2">
                        Request ID: <code className="rounded bg-[var(--a-sunk-soft)] px-1.5 py-0.5">{e.requestId}</code>
                      </p>
                    )}
                    {e.stack && <pre className="max-h-72 overflow-auto rounded-xl bg-[var(--a-sunk-soft)] p-3 whitespace-pre-wrap">{e.stack}</pre>}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Pager page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />
        </>
      )}
      <ConfirmDialog open={confirm} title="Clear the error log?" confirmLabel="Clear log" danger onConfirm={clear} onClose={() => setConfirm(false)}>
        <p>All recorded errors are removed. The sign-in and activity logs are not affected.</p>
      </ConfirmDialog>
    </>
  );
}
