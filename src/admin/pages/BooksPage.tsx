import { useEffect, useState } from 'react';
import { ApiError, assetUrl, del, get, patch, post, type Author, type Book, type BookStatus, categoryLabel, type Category, type DocumentList, type Paged, type Tag } from '../api';
import { STATUS_LABEL as DOC_STATUS } from './UploadPage';
import { useAuth } from '../auth';
import { DeleteAll } from '../DeleteAll';
import { Link, navigate, useQueryState } from '../router';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorNotice, Loading, PageHeader, Pager, SelectInput, TextInput, formatDate, useDebounced, useLoad, useToast } from '../ui';

const PAGE_SIZE = 15;

export const STATUS_LABEL: Record<BookStatus, string> = { draft: 'Draft', published: 'Published', archived: 'Archived', coming_soon: 'Coming soon' };
export const statusTone = (s: BookStatus) => (s === 'published' ? 'green' : s === 'draft' ? 'amber' : s === 'coming_soon' ? 'blue' : 'neutral') as 'green' | 'amber' | 'blue' | 'neutral';

type BulkAction = 'publish' | 'unpublish' | 'feature' | 'unfeature' | 'archive' | 'delete' | 'restore';
const BULK_DONE: Record<BulkAction, string> = {
  publish: 'published',
  unpublish: 'moved to drafts',
  feature: 'featured',
  unfeature: 'unfeatured',
  archive: 'archived',
  delete: 'deleted',
  restore: 'restored',
};

export function BooksPage() {
  const { can } = useAuth();
  const toast = useToast();
  const [params, setParams] = useQueryState();
  const [q, setQ] = useState(params.get('q') ?? '');
  const debouncedQ = useDebounced(q.trim());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<{ kind: 'delete' | 'purge' | 'bulk-delete'; books: Book[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const trash = params.get('trash') === 'only';
  const status = params.get('status') ?? '';
  const categoryId = params.get('categoryId') ?? '';
  const authorId = params.get('authorId') ?? '';
  const tagId = params.get('tagId') ?? '';
  const featured = params.get('featured') ?? '';
  const fromPdf = params.get('fromPdf') ?? '';
  const sort = params.get('sort') ?? 'updatedAt';
  const dir = params.get('dir') ?? (['title', 'author', 'category', 'status'].includes(sort) ? 'asc' : 'desc');
  const page = Number(params.get('page') ?? '1') || 1;

  useEffect(() => {
    document.title = 'Books · OpenShelves Admin';
  }, []);
  useEffect(() => {
    if (debouncedQ !== (params.get('q') ?? '')) setParams({ q: debouncedQ || undefined, page: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const settings = useLoad(() => get<{ softDelete: boolean }>('/settings'), []);
  const categories = useLoad(() => get<{ items: Category[] }>('/categories'), []);
  const authors = useLoad(() => get<{ items: Author[] }>('/authors'), []);
  const tags = useLoad(() => get<{ items: Tag[] }>('/tags'), []);
  // the latest uploaded PDFs and how they are getting on
  const uploads = useLoad(() => (can('books:create') ? get<DocumentList>('/documents', { pageSize: 4 }) : Promise.resolve(null)), []);
  const list = useLoad(
    () => get<Paged<Book>>('/books', { q: params.get('q') ?? '', status, categoryId, authorId, tagId, featured, fromPdf, sort, dir, page, pageSize: PAGE_SIZE, trash: trash ? 'only' : 'none' }),
    [params.toString()],
  );
  useEffect(() => setSelected(new Set()), [params.toString()]);

  const soft = settings.data?.softDelete ?? true;
  const set = (k: string, v: string) => setParams({ [k]: v || undefined, page: undefined });
  const filtered = Boolean(params.get('q') || status || categoryId || authorId || tagId || featured || fromPdf);
  const items = list.data?.items ?? [];
  const allSelected = items.length > 0 && items.every((b) => selected.has(b.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const fail = (err: unknown, fallback: string) => toast(err instanceof ApiError ? err.message : fallback, 'error');

  async function toggleFeatured(b: Book) {
    try {
      await patch(`/books/${b.id}`, { featured: !b.featured });
      toast(b.featured ? `“${b.title}” is no longer featured.` : `“${b.title}” is now featured.`);
      list.reload();
    } catch (err) {
      fail(err, 'Could not update the book.');
    }
  }

  async function restore(b: Book) {
    try {
      await post(`/books/${b.id}/restore`);
      toast(`Restored “${b.title}”.`);
      list.reload();
    } catch (err) {
      fail(err, 'Could not restore the book.');
    }
  }

  async function bulk(action: BulkAction) {
    const ids = [...selected];
    try {
      const res = await post<{ affected: number }>('/books/bulk', { ids, action });
      toast(`${res.affected} of ${ids.length} book${ids.length === 1 ? '' : 's'} ${BULK_DONE[action]}.`);
      setSelected(new Set());
      list.reload();
    } catch (err) {
      fail(err, 'The bulk action failed.');
    }
  }

  async function confirmed() {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === 'bulk-delete') {
        await bulk('delete');
      } else {
        const b = confirm.books[0]!;
        await del(confirm.kind === 'purge' ? `/books/${b.id}/permanent` : `/books/${b.id}`);
        toast(confirm.kind === 'purge' || !soft ? `Deleted “${b.title}”.` : `Moved “${b.title}” to the trash.`);
        list.reload();
      }
      setConfirm(null);
    } catch (err) {
      fail(err, 'Could not delete.');
    } finally {
      setBusy(false);
    }
  }

  const bulkButtons: Array<{ action: BulkAction; label: string; show: boolean }> = trash
    ? [{ action: 'restore', label: 'Restore', show: can('books:delete') }]
    : [
        { action: 'publish', label: 'Publish', show: can('books:update') },
        { action: 'unpublish', label: 'Unpublish', show: can('books:update') },
        { action: 'feature', label: 'Feature', show: can('books:feature') },
        { action: 'unfeature', label: 'Unfeature', show: can('books:feature') },
        { action: 'archive', label: 'Archive', show: can('books:update') },
      ];

  return (
    <>
      <PageHeader
        title={trash ? 'Trash' : 'Books'}
        description={trash ? 'Deleted books. They are hidden from the public site; restore them, or delete them for good.' : 'Search, filter and manage every title in the library.'}
        actions={
          <>
            {can('books:delete') && list.data && (list.data.total > 0 || params.toString() !== '' ) && <DeleteAll noun="book" path="/books/delete-all" scope={trash ? 'trash' : 'library'} toTrash={soft} onDone={() => (setSelected(new Set()), list.reload())} />}
            {can('books:feature') && !trash && (
              <Button variant="secondary" onClick={() => navigate('/admin/featured')}>
                Featured order
              </Button>
            )}
            {can('books:create') && !trash && (
              <>
                <Button variant="secondary" onClick={() => navigate('/admin/books/new')}>
                  Add one by hand
                </Button>
                <Button onClick={() => navigate('/admin/books/upload')}>Upload books</Button>
              </>
            )}
          </>
        }
      />

      <div role="tablist" aria-label="Library or trash" className="mb-4 inline-flex rounded-full bg-[var(--a-sunk)] p-1 text-sm font-medium">
        {[
          ['Library', false],
          ['Trash', true],
        ].map(([label, isTrash]) => (
          <button
            key={String(label)}
            role="tab"
            type="button"
            aria-selected={trash === isTrash}
            onClick={() => setParams({ trash: isTrash ? 'only' : undefined, page: undefined, status: undefined })}
            className={`cursor-pointer rounded-full px-5 py-1.5 ${trash === isTrash ? 'bg-white shadow-sm' : 'text-[var(--a-ink2)]'}`}
          >
            {String(label)}
          </button>
        ))}
      </div>

      {!trash && uploads.data && (uploads.data.total > 0 || uploads.data.counts.failed > 0) && (
        <section aria-labelledby="recent-uploads" className="mb-5 rounded-2xl bg-white p-4 adm-clay-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="recent-uploads" className="text-base font-semibold">
              Recent uploads
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Link to="/admin/books/upload?bucket=processing" className="rounded-full bg-[var(--a-info-bg)] px-3 py-1 text-[var(--a-info)]">
                {uploads.data.counts.processing} processing
              </Link>
              <Link to="/admin/books/upload?bucket=needs_review" className="rounded-full bg-[var(--a-warn-bg)] px-3 py-1 text-[var(--a-warn)]">
                {uploads.data.counts.needs_review} need review
              </Link>
              <Link to="/admin/books/upload?bucket=failed" className="rounded-full bg-[var(--a-bad-bg)] px-3 py-1 text-[var(--a-bad)]">
                {uploads.data.counts.failed} failed
              </Link>
              <Link to="/admin/books/upload" className="text-[var(--a-jade-ink)] underline">
                See all
              </Link>
            </div>
          </div>
          <ul className="mt-3 divide-y divide-[var(--a-line)]">
            {uploads.data.items.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 truncate">
                  <span className="font-medium">{d.result?.title?.value ?? d.originalName}</span> <span className="text-[var(--a-ink2)]">{d.originalName}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={d.status === 'ready' ? 'green' : d.status === 'failed' ? 'red' : 'blue'}>{DOC_STATUS[d.status]}</Badge>
                  {d.status === 'ready' && !d.reviewedAt && (
                    <Link to={`/admin/books/new?document=${d.id}`} className="text-[var(--a-jade-ink)] underline">
                      Review
                    </Link>
                  )}
                  {d.bookId && (
                    <Link to={`/admin/books/${d.bookId}`} className="text-[var(--a-jade-ink)] underline">
                      Open
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <form role="search" aria-label="Filter books" onSubmit={(e) => e.preventDefault()} className="mb-5 grid gap-3 rounded-2xl bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
        <TextInput className="lg:col-span-2" label="Search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, author, ISBN, category, tag or status" />
        <SelectInput label="Status" value={status} onChange={(e) => set('status', e.target.value)} disabled={trash}>
          <option value="">All statuses</option>
          {(Object.keys(STATUS_LABEL) as BookStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Category" value={categoryId} onChange={(e) => set('categoryId', e.target.value)}>
          <option value="">All categories</option>
          {categories.data?.items.map((c) => (
            <option key={c.id} value={c.id}>
              {categoryLabel(c, categories.data!.items)}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Author" value={authorId} onChange={(e) => set('authorId', e.target.value)}>
          <option value="">All authors</option>
          {authors.data?.items.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Tag" value={tagId} onChange={(e) => set('tagId', e.target.value)}>
          <option value="">All tags</option>
          {tags.data?.items.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Source" value={fromPdf} onChange={(e) => set('fromPdf', e.target.value)}>
          <option value="">All books</option>
          <option value="true">Made from a PDF</option>
          <option value="false">Added by hand</option>
        </SelectInput>
        <SelectInput label="Featured" value={featured} onChange={(e) => set('featured', e.target.value)}>
          <option value="">Any</option>
          <option value="true">Featured only</option>
          <option value="false">Not featured</option>
        </SelectInput>
        <SelectInput
          label="Sort by"
          value={`${sort}:${dir}`}
          onChange={(e) => {
            const [s, d] = e.target.value.split(':');
            setParams({ sort: s, dir: d, page: undefined });
          }}
        >
          <option value="updatedAt:desc">Recently edited</option>
          <option value="createdAt:desc">Newest added</option>
          <option value="createdAt:asc">Oldest added</option>
          <option value="title:asc">Title A–Z</option>
          <option value="title:desc">Title Z–A</option>
          <option value="author:asc">Author A–Z</option>
          <option value="category:asc">Category A–Z</option>
          <option value="popularity:desc">Most popular</option>
          <option value="status:asc">Status</option>
          <option value="publishedYear:desc">Year (newest)</option>
        </SelectInput>
        {filtered && (
          <div className="flex items-end">
            <Button
              variant="ghost"
              onClick={() => {
                setQ('');
                navigate(`/admin/books${trash ? '?trash=only' : ''}`, { replace: true });
              }}
            >
              Clear filters
            </Button>
          </div>
        )}
      </form>

      {selected.size > 0 && (
        <div role="region" aria-label="Bulk actions" className="sticky top-16 z-10 mb-4 flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--a-ink)] px-4 py-3 text-sm text-white shadow-lg">
          <span className="mr-2 font-medium" aria-live="polite">
            {selected.size} selected
          </span>
          {bulkButtons
            .filter((b) => b.show)
            .map((b) => (
              <Button key={b.action} variant="secondary" className="py-1.5" onClick={() => bulk(b.action)}>
                {b.label}
              </Button>
            ))}
          {!trash && can('books:delete') && (
            <Button variant="danger" className="py-1.5" onClick={() => setConfirm({ kind: 'bulk-delete', books: items.filter((b) => selected.has(b.id)) })}>
              {soft ? 'Move to trash' : 'Delete'}
            </Button>
          )}
          <Button variant="ghost" className="ml-auto py-1.5 text-white hover:bg-white/15" onClick={() => setSelected(new Set())}>
            Clear selection
          </Button>
        </div>
      )}

      {list.error ? <ErrorNotice error={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.data ? <Loading /> : null}
      {list.data && items.length === 0 && (
        <EmptyState title={trash ? 'The trash is empty' : filtered ? 'No books match those filters' : 'No books yet'}>{trash ? 'Deleted books will appear here.' : filtered ? 'Try a broader search.' : 'Add the first title to get started.'}</EmptyState>
      )}
      {list.data && items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl bg-white adm-clay-sm" aria-busy={list.loading}>
            <table className="w-full min-w-[52rem] text-left text-sm">
              <caption className="sr-only">{trash ? 'Deleted books' : 'Books in the library'}, {list.data.total} results</caption>
              <thead className="border-b border-[var(--a-line)] text-xs uppercase tracking-wide text-[var(--a-ink2)]">
                <tr>
                  <th scope="col" className="w-10 px-4 py-3">
                    <input type="checkbox" className="h-4 w-4" aria-label="Select all books on this page" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((b) => b.id)))} />
                  </th>
                  <th scope="col" className="px-2 py-3 font-medium">Book</th>
                  <th scope="col" className="px-4 py-3 font-medium">Category</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 font-medium">Views</th>
                  <th scope="col" className="px-4 py-3 font-medium">{trash ? 'Deleted' : 'Updated'}</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--a-line)]">
                {items.map((b) => (
                  <tr key={b.id} className={selected.has(b.id) ? 'bg-[var(--a-plate-2)]' : undefined}>
                    <td className="px-4 py-3">
                      <input type="checkbox" className="h-4 w-4" aria-label={`Select ${b.title}`} checked={selected.has(b.id)} onChange={() => toggle(b.id)} />
                    </td>
                    <td className="px-2 py-3">
                      <Link to={trash ? `/admin/books/${b.id}` : `/admin/books/${b.id}`} className="flex items-center gap-3 focus-visible:outline-2 focus-visible:outline-[var(--a-jade-ink)]">
                        {b.thumbUrl ? <img src={assetUrl(b.thumbUrl)!} alt="" loading="lazy" className="h-14 w-11 flex-none rounded-md object-cover" /> : <span className="h-14 w-11 flex-none rounded-md bg-[var(--a-sunk)]" aria-hidden="true" />}
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {b.title} {b.featured && <span title="Featured" aria-label="Featured">★</span>}{' '}
                            {b.sourceDocument && <Badge tone={b.sourceDocument.needsReview && b.status === 'draft' ? 'amber' : 'blue'}>{b.sourceDocument.needsReview && b.status === 'draft' ? 'PDF · needs review' : 'PDF'}</Badge>}
                          </span>
                          <span className="block truncate text-xs text-[var(--a-ink2)]">{b.authors.map((a) => a.name).join(', ') || 'No author'}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-[var(--a-ink)]">{b.category?.name ?? '—'}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status]}</Badge>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-[var(--a-ink2)]">{b.viewCount}</td>
                    <td className="px-4 py-3 text-[var(--a-ink2)]">{formatDate(trash ? b.deletedAt : b.updatedAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-1">
                        {trash ? (
                          can('books:delete') && (
                            <>
                              <Button variant="ghost" className="px-3 py-1.5" onClick={() => restore(b)} aria-label={`Restore ${b.title}`}>
                                Restore
                              </Button>
                              <Button variant="ghost" className="px-3 py-1.5 text-[var(--a-bad)]" onClick={() => setConfirm({ kind: 'purge', books: [b] })} aria-label={`Delete ${b.title} forever`}>
                                Delete forever
                              </Button>
                            </>
                          )
                        ) : (
                          <>
                            <Button variant="ghost" className="px-3 py-1.5" onClick={() => navigate(`/admin/books/${b.id}`)} aria-label={`Edit ${b.title}`}>
                              Edit
                            </Button>
                            <Button variant="ghost" className="px-3 py-1.5" onClick={() => navigate(`/admin/books/${b.id}/preview`)} aria-label={`Preview ${b.title}`}>
                              Preview
                            </Button>
                            {can('books:feature') && (
                              <Button variant="ghost" className="px-3 py-1.5" onClick={() => toggleFeatured(b)} aria-pressed={b.featured} aria-label={`${b.featured ? 'Unfeature' : 'Feature'} ${b.title}`}>
                                {b.featured ? 'Unfeature' : 'Feature'}
                              </Button>
                            )}
                            {can('books:delete') && (
                              <Button variant="ghost" className="px-3 py-1.5 text-[var(--a-bad)]" onClick={() => setConfirm({ kind: 'delete', books: [b] })} aria-label={`Delete ${b.title}`}>
                                Delete
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={(p) => setParams({ page: p > 1 ? String(p) : undefined })} />
        </>
      )}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'purge' ? 'Delete this book forever?' : confirm?.kind === 'bulk-delete' ? `${soft ? 'Move' : 'Delete'} ${confirm.books.length} books${soft ? ' to the trash' : ''}?` : soft ? 'Move this book to the trash?' : 'Delete this book?'}
        confirmLabel={confirm?.kind === 'purge' || !soft ? 'Delete' : 'Move to trash'}
        danger
        busy={busy}
        onConfirm={confirmed}
        onClose={() => !busy && setConfirm(null)}
      >
        {confirm?.kind === 'purge' ? (
          <p>“{confirm.books[0]?.title}” and its cover and sample files will be erased. This cannot be undone.</p>
        ) : confirm?.kind === 'bulk-delete' ? (
          <p>
            {confirm.books.length} selected books will disappear from the public site{soft ? ' immediately. You can restore them from the Trash tab.' : ' and be erased for good. This cannot be undone.'}
          </p>
        ) : (
          <p>
            “{confirm?.books[0]?.title}” will disappear from the public site{soft ? ' immediately. You can restore it from the Trash tab.' : ' and be erased for good, with its cover and sample files. This cannot be undone.'} To keep it but hide it, set its status to <strong>Archived</strong> instead.
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
