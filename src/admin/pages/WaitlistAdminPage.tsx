import { useEffect } from 'react';
import { ApiError, assetUrl, del, get, type Paged } from '../api';
import { Badge, Button, EmptyState, ErrorNotice, Loading, PageHeader, Pager, formatDateTime, useLoad, useToast } from '../ui';
import { useQueryState } from '../router';

interface Row {
  id: string;
  email: string;
  kind: 'book' | 'series' | 'newsletter';
  what: string;
  notifiedAt: string | null;
  createdAt: string;
}

const TABS = [
  ['all', 'Everyone'],
  ['book', 'Coming-soon books'],
  ['series', 'Comic series'],
  ['newsletter', 'Newsletter'],
] as const;
const KIND = { book: 'Book', series: 'Series', newsletter: 'Newsletter' } as const;

/** Who asked to be told when a book goes live, when a comic series gets a new issue, or about news */
export function WaitlistAdminPage() {
  const toast = useToast();
  const [params, setParams] = useQueryState();
  const kind = params.get('kind') ?? 'all';
  const page = Number(params.get('page') ?? 1) || 1;
  useEffect(() => {
    document.title = 'Waitlist · OpenShelves Admin';
  }, []);
  const list = useLoad(() => get<Paged<Row> & { counts: Record<string, number> }>('/waitlist', { kind, page, pageSize: 30 }), [kind, page]);
  return (
    <>
      <PageHeader
        title="Waitlist"
        description="People who asked to be emailed. A book’s waiters are emailed once when it goes live; a series’ followers each time a new issue is published. Everyone can unsubscribe from the email."
        actions={
          <a href={assetUrl(`/api/v1/admin/waitlist/export?kind=${kind}`)!} className="rounded-full border border-[var(--a-line)] bg-white px-5 py-2.5 text-sm font-medium hover:bg-[var(--a-sunk-soft)]">
            Download CSV
          </a>
        }
      />
      <div role="tablist" aria-label="Filter the waitlist" className="mb-4 flex flex-wrap gap-1.5">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" type="button" aria-selected={kind === id} onClick={() => setParams({ kind: id === 'all' ? undefined : id, page: undefined })} className={`cursor-pointer rounded-full px-4 py-2 text-sm font-medium ${kind === id ? 'adm-solid text-white' : 'bg-white hover:bg-[var(--a-sunk)]'}`}>
            {label}
            {id !== 'all' && list.data?.counts[id] ? <span className="ml-1.5 opacity-70">{list.data.counts[id]}</span> : null}
          </button>
        ))}
      </div>
      {list.error ? <ErrorNotice error={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.data && <Loading />}
      {list.data && list.data.items.length === 0 && <EmptyState title="No sign-ups yet">They appear here when readers press “Notify me”, “Follow” or “Subscribe”.</EmptyState>}
      {list.data && list.data.items.length > 0 && (
        <div className="overflow-x-auto rounded-2xl bg-white adm-clay-sm">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Waitlist sign-ups</caption>
            <thead className="border-b border-[var(--a-line)] text-[var(--a-ink2)]">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Email</th>
                <th scope="col" className="px-4 py-3 font-medium">Waiting for</th>
                <th scope="col" className="px-4 py-3 font-medium">Signed up</th>
                <th scope="col" className="px-4 py-3 font-medium">Emailed</th>
                <th scope="col" className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--a-line)]">
              {list.data.items.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">{r.email}</td>
                  <td className="px-4 py-3">
                    <Badge>{KIND[r.kind]}</Badge> {r.kind !== 'newsletter' && r.what}
                  </td>
                  <td className="px-4 py-3 text-[var(--a-ink2)]">{formatDateTime(r.createdAt)}</td>
                  <td className="px-4 py-3 text-[var(--a-ink2)]">{r.notifiedAt ? formatDateTime(r.notifiedAt) : '—'}</td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      variant="ghost"
                      className="px-3 py-1 text-[var(--a-bad)]"
                      aria-label={`Remove ${r.email}`}
                      onClick={async () => {
                        try {
                          await del(`/waitlist/${r.id}`);
                          list.reload();
                        } catch (err) {
                          toast(err instanceof ApiError ? err.message : 'Could not remove it.', 'error');
                        }
                      }}
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && list.data.total > list.data.pageSize && <Pager page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(p) => setParams({ page: p === 1 ? undefined : String(p) })} />}
    </>
  );
}
