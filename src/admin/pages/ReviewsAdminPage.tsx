import { useEffect, useState } from 'react';
import { ApiError, del, get, patch, type Paged } from '../api';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorNotice, Loading, PageHeader, Pager, TextInput, formatDate, useDebounced, useLoad, useToast } from '../ui';
import { useQueryState } from '../router';

interface Review {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  status: 'published' | 'hidden';
  reports: number;
  reader: string;
  email: string;
  subject: string;
  kind: 'book' | 'comic';
  createdAt: string;
}

const TABS = [
  ['all', 'All'],
  ['reported', 'Reported'],
  ['published', 'Shown'],
  ['hidden', 'Hidden'],
] as const;

/** Reader ratings and reviews: hide the ones that do not belong, delete the worst, and see what readers reported */
export function ReviewsAdminPage() {
  const toast = useToast();
  const [params, setParams] = useQueryState();
  const status = params.get('status') ?? 'all';
  const page = Number(params.get('page') ?? 1) || 1;
  const [q, setQ] = useState(params.get('q') ?? '');
  const term = useDebounced(q.trim(), 300);
  const [confirm, setConfirm] = useState<Review | null>(null);
  useEffect(() => {
    document.title = 'Reviews · OpenShelves Admin';
  }, []);
  useEffect(() => {
    if (term !== (params.get('q') ?? '')) setParams({ q: term || undefined, page: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);
  const list = useLoad(() => get<Paged<Review>>('/reviews', { status, page, q: params.get('q') ?? undefined, pageSize: 20 }), [status, page, params.get('q')]);

  async function run(fn: () => Promise<unknown>, done: string) {
    try {
      await fn();
      toast(done);
      list.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'That did not work.', 'error');
    }
  }

  return (
    <>
      <PageHeader title="Reviews" description="Readers rate and review books and comics. New reviews appear at once; hide or delete any that break the rules. Reviews that readers reported come first." />
      <div role="tablist" aria-label="Filter reviews" className="mb-4 flex flex-wrap gap-1.5">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" type="button" aria-selected={status === id} onClick={() => setParams({ status: id === 'all' ? undefined : id, page: undefined })} className={`cursor-pointer rounded-full px-4 py-2 text-sm font-medium ${status === id ? 'adm-solid text-white' : 'bg-white hover:bg-[var(--a-sunk)]'}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="mb-4 max-w-sm">
        <TextInput label="Search reviews" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reader, title or words in the review" />
      </div>
      {list.error ? <ErrorNotice error={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.data && <Loading />}
      {list.data && list.data.items.length === 0 && <EmptyState title="No reviews here">Nothing matches this view.</EmptyState>}
      {list.data && list.data.items.length > 0 && (
        <ul className="space-y-3">
          {list.data.items.map((r) => (
            <li key={r.id} className="rounded-2xl bg-white p-4 adm-clay-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span aria-label={`${r.rating} out of 5`} className="text-[#c48a00]">
                  {'★'.repeat(r.rating)}
                  <span className="text-[var(--a-line)]">{'★'.repeat(5 - r.rating)}</span>
                </span>
                <span className="font-medium">{r.subject}</span>
                <Badge>{r.kind === 'book' ? 'Book' : 'Comic'}</Badge>
                {r.status === 'hidden' && <Badge tone="red">Hidden</Badge>}
                {r.reports > 0 && <Badge tone="amber">{r.reports} {r.reports === 1 ? 'report' : 'reports'}</Badge>}
              </div>
              {r.title && <p className="mt-1 font-medium">{r.title}</p>}
              {r.body && <p className="mt-1 whitespace-pre-line text-sm">{r.body}</p>}
              <p className="mt-2 text-xs text-[var(--a-ink2)]">
                {r.reader} ({r.email}) · {formatDate(r.createdAt)}
              </p>
              <div className="mt-2 flex gap-2">
                {r.status === 'published' ? (
                  <Button variant="secondary" className="px-3 py-1" onClick={() => run(() => patch(`/reviews/${r.id}`, { status: 'hidden' }), 'Review hidden.')}>
                    Hide
                  </Button>
                ) : (
                  <Button variant="secondary" className="px-3 py-1" onClick={() => run(() => patch(`/reviews/${r.id}`, { status: 'published' }), 'Review shown again.')}>
                    Show again
                  </Button>
                )}
                {r.status === 'published' && r.reports > 0 && (
                  <Button variant="ghost" className="px-3 py-1" onClick={() => run(() => patch(`/reviews/${r.id}`, { status: 'published' }), 'Reports cleared.')}>
                    Dismiss reports
                  </Button>
                )}
                <Button variant="ghost" className="px-3 py-1 text-[var(--a-bad)]" onClick={() => setConfirm(r)}>
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.data && list.data.total > list.data.pageSize && <Pager page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(p) => setParams({ page: p === 1 ? undefined : String(p) })} />}
      <ConfirmDialog
        open={confirm !== null}
        title="Delete this review?"
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          if (confirm) await run(() => del(`/reviews/${confirm.id}`), 'Review deleted.');
          setConfirm(null);
        }}
        onClose={() => setConfirm(null)}
      >
        <p>The review is erased for good. Hiding it instead keeps it here but off the site.</p>
      </ConfirmDialog>
    </>
  );
}
