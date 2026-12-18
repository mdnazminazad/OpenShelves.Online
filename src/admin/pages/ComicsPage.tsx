import { useEffect, useState } from 'react';
import { ApiError, api, assetUrl, get, post } from '../api';
import { UPLOAD_LABEL, uploadBusy, type ComicList, type ComicRow } from '../comicApi';
import { useAuth } from '../auth';
import { DeleteAll } from '../DeleteAll';
import { Link, navigate, useQueryState } from '../router';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorNotice, Loading, Pager, PageHeader, SelectInput, TextInput, cx, formatDate, useDebounced, useLoad, useToast } from '../ui';

const TABS = [
  ['all', 'All'],
  ['draft', 'Drafts'],
  ['published', 'Published'],
  ['archived', 'Archived'],
  ['needs_review', 'Needs review'],
  ['trash', 'Trash'],
] as const;
type Tab = (typeof TABS)[number][0];

const STATUS_TONE = { draft: 'neutral', published: 'green', archived: 'amber' } as const;
const ACCESS_LABEL = { public: 'Public', registered: 'Registered users', private: 'Private' } as const;

/** Every comic: filter by status, find the ones that still need a person's eyes, and open them to review, edit or publish */
export function ComicsPage() {
  const { can } = useAuth();
  const toast = useToast();
  const [params, setParams] = useQueryState();
  const tab = (params.get('status') ?? 'all') as Tab;
  const page = Number(params.get('page') ?? 1) || 1;
  const series = params.get('series') ?? '';
  const [q, setQ] = useState(params.get('q') ?? '');
  const term = useDebounced(q.trim(), 300);
  const [confirm, setConfirm] = useState<{ comic: ComicRow; kind: 'trash' | 'purge' } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = 'Comics · OpenShelves Admin';
  }, []);
  useEffect(() => {
    if (term !== (params.get('q') ?? '')) setParams({ q: term || undefined, page: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  const { data, error, loading, reload } = useLoad(() => get<ComicList>('/comics', { status: tab, page, q: params.get('q') ?? undefined, series: series || undefined, pageSize: 20 }), [tab, page, params.get('q'), series]);

  // keep the list fresh while files are being read
  const working = data?.items.some((c) => c.source && uploadBusy(c.source.status)) ?? false;
  useEffect(() => {
    if (!working) return;
    const t = window.setInterval(reload, 3000);
    return () => window.clearInterval(t);
  }, [working, reload]);

  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast(done);
      setConfirm(null);
      reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'That did not work.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Comics"
        description="Upload comics as PDF, CBZ, CBR or a ZIP of page images. Each starts as a draft that visitors cannot see until you review and publish it."
        actions={
          <>
            {can('comics:delete') && data && (tab === 'trash' ? data.counts.trash : data.counts.all) > 0 && <DeleteAll noun="comic" path="/comics/delete-all" scope={tab === 'trash' ? 'trash' : 'library'} onDone={reload} />}
            {can('comics:create') && <Button onClick={() => navigate('/admin/comics/upload')}>Upload comics</Button>}
          </>
        }
      />

      <div role="tablist" aria-label="Filter comics" className="mb-4 flex flex-wrap gap-1.5">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setParams({ status: id === 'all' ? undefined : id, page: undefined })} className={cx('cursor-pointer rounded-full px-4 py-2 text-sm font-medium', tab === id ? 'adm-solid text-white' : 'bg-white text-[var(--a-ink)] hover:bg-[var(--a-sunk)]')}>
            {label}
            {data && data.counts[id] > 0 && id !== 'all' && <span className="ml-1.5 opacity-70">{data.counts[id]}</span>}
          </button>
        ))}
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_14rem]">
        <TextInput label="Search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, series, publisher or file name" />
        <SelectInput label="Series" value={series} onChange={(e) => setParams({ series: e.target.value || undefined, page: undefined })}>
          <option value="">All series</option>
          {data?.series.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectInput>
      </div>

      {error ? <ErrorNotice error={error} onRetry={reload} /> : null}
      {loading && !data && <Loading />}
      {data && data.items.length === 0 && (
        <EmptyState title={tab === 'all' && !term && !series ? 'No comics yet' : 'Nothing matches'}>
          {tab === 'all' && !term && !series ? (
            can('comics:create') ? (
              <Link to="/admin/comics/upload" className="text-[var(--a-jade-ink)] underline">
                Upload your first comic
              </Link>
            ) : (
              'A librarian can upload comics.'
            )
          ) : (
            'Try another tab or clear the search.'
          )}
        </EmptyState>
      )}

      {data && data.items.length > 0 && (
        <ul className="space-y-3" aria-label="Comics">
          {data.items.map((c) => (
            <li key={c.id} className="rounded-2xl bg-white p-4 adm-clay-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 gap-4">
                  {c.coverThumbUrl ? <img src={assetUrl(c.coverThumbUrl)!} alt="" loading="lazy" className="h-24 w-16 flex-none rounded-lg object-cover" /> : <span className="h-24 w-16 flex-none rounded-lg bg-[var(--a-sunk)]" aria-hidden="true" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/admin/comics/${c.id}`} className="min-w-0 max-w-full truncate font-medium hover:underline">
                        {c.title}
                      </Link>
                      {c.deletedAt ? <Badge tone="red">In trash</Badge> : <Badge tone={STATUS_TONE[c.status]}>{c.status[0]!.toUpperCase() + c.status.slice(1)}</Badge>}
                      {!c.deletedAt && c.status === 'published' && c.access !== 'public' && <Badge tone="blue">{ACCESS_LABEL[c.access]}</Badge>}
                      {c.featured && <Badge tone="blue">Featured</Badge>}
                      {c.needsReview.length > 0 && !c.deletedAt && <Badge tone="amber">Needs review · {c.needsReview.length}</Badge>}
                    </div>
                    <p className="mt-0.5 truncate text-sm text-[var(--a-ink)]">
                      {c.series ? `${c.series}${c.issueNumber ? ` #${c.issueNumber}` : ''}` : c.issueNumber ? `Issue ${c.issueNumber}` : 'No series'}
                      {' · '}
                      {c.pageCount} {c.pageCount === 1 ? 'page' : 'pages'}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[var(--a-ink2)]">
                      {c.source ? (
                        <>
                          From <span className="font-medium">{c.source.originalName}</span>
                          {c.source.status !== 'ready' && ` · ${UPLOAD_LABEL[c.source.status]}${c.source.status === 'building_pages' && c.source.pageCount ? ` ${c.source.pagesDone}/${c.source.pageCount}` : ''}`}
                        </>
                      ) : (
                        'No source file'
                      )}
                      {' · updated '}
                      {formatDate(c.updatedAt)}
                    </p>
                    {c.source?.status === 'failed' && (
                      <p role="alert" className="mt-1 text-sm text-[var(--a-bad)]">
                        {c.source.error}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {c.deletedAt ? (
                    can('comics:delete') && (
                      <>
                        <Button variant="secondary" className="px-4 py-2" disabled={busy} onClick={() => act(() => post(`/comics/${c.id}/restore`), `Restored “${c.title}”.`)}>
                          Restore
                        </Button>
                        <Button variant="ghost" className="px-3 py-2 text-[var(--a-bad)]" onClick={() => setConfirm({ comic: c, kind: 'purge' })}>
                          Delete forever
                        </Button>
                      </>
                    )
                  ) : (
                    <>
                      <Link to={`/admin/comics/${c.id}`} className="rounded-full adm-solid px-4 py-2 text-sm font-medium text-white hover:bg-black">
                        {c.status === 'draft' ? 'Review' : 'Edit'}
                      </Link>
                      {can('comics:delete') && (
                        <Button variant="ghost" className="px-3 py-2 text-[var(--a-bad)]" onClick={() => setConfirm({ comic: c, kind: 'trash' })} aria-label={`Move ${c.title} to the trash`}>
                          Delete
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && data.total > data.pageSize && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setParams({ page: p === 1 ? undefined : String(p) })} />}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'purge' ? 'Delete this comic forever?' : 'Move this comic to the trash?'}
        confirmLabel={confirm?.kind === 'purge' ? 'Delete forever' : 'Move to trash'}
        danger
        busy={busy}
        onConfirm={() => confirm && act(() => (confirm.kind === 'purge' ? api('DELETE', `/comics/${confirm.comic.id}/permanent`) : api('DELETE', `/comics/${confirm.comic.id}`)), confirm.kind === 'purge' ? 'Deleted for good.' : `Moved “${confirm.comic.title}” to the trash.`)}
        onClose={() => setConfirm(null)}
      >
        {confirm?.kind === 'purge' ? (
          <p>“{confirm.comic.title}”, its pages, its cover and the uploaded file are removed for good. This cannot be undone.</p>
        ) : (
          <p>“{confirm?.comic.title}” disappears from the site. You can restore it from the Trash tab.</p>
        )}
      </ConfirmDialog>
    </>
  );
}
