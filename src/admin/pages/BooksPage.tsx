import { useEffect, useState } from 'react';
import { ApiError, assetUrl, del, get, patch, type Author, type Book, type Category, type Paged } from '../api';
import { useAuth } from '../auth';
import { Link, navigate, useQueryState } from '../router';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorNotice, Loading, PageHeader, Pager, SelectInput, TextInput, formatDate, useDebounced, useLoad, useToast } from '../ui';

const PAGE_SIZE = 15;

export function BooksPage() {
  const { can } = useAuth();
  const toast = useToast();
  const [params, setParams] = useQueryState();
  const [q, setQ] = useState(params.get('q') ?? '');
  const debouncedQ = useDebounced(q.trim());
  const [toDelete, setToDelete] = useState<Book | null>(null);
  const [busy, setBusy] = useState(false);

  const status = params.get('status') ?? '';
  const categoryId = params.get('categoryId') ?? '';
  const authorId = params.get('authorId') ?? '';
  const featured = params.get('featured') ?? '';
  const sort = params.get('sort') ?? 'updatedAt';
  const dir = params.get('dir') ?? (sort === 'title' ? 'asc' : 'desc');
  const page = Number(params.get('page') ?? '1') || 1;

  useEffect(() => {
    document.title = 'Books · BookNest Admin';
  }, []);
  // keep the URL in step with the (debounced) search box
  useEffect(() => {
    if (debouncedQ !== (params.get('q') ?? '')) setParams({ q: debouncedQ || undefined, page: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const categories = useLoad(() => get<{ items: Category[] }>('/categories'), []);
  const authors = useLoad(() => get<{ items: Author[] }>('/authors'), []);
  const list = useLoad(
    () => get<Paged<Book>>('/books', { q: params.get('q') ?? '', status, categoryId, authorId, featured, sort, dir, page, pageSize: PAGE_SIZE }),
    [params.toString()],
  );

  const set = (k: string, v: string) => setParams({ [k]: v || undefined, page: undefined });
  const filtered = Boolean(params.get('q') || status || categoryId || authorId || featured);

  async function toggleFeatured(b: Book) {
    try {
      await patch(`/books/${b.id}`, { featured: !b.featured });
      toast(b.featured ? `“${b.title}” is no longer featured.` : `“${b.title}” is now featured.`);
      list.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not update the book.', 'error');
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setBusy(true);
    try {
      await del(`/books/${toDelete.id}`);
      toast(`Deleted “${toDelete.title}”.`);
      setToDelete(null);
      list.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not delete the book.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Books"
        description="Search, filter and manage every title in the library."
        actions={can('books:create') && <Button onClick={() => navigate('/admin/books/new')}>Add book</Button>}
      />

      <form role="search" aria-label="Filter books" onSubmit={(e) => e.preventDefault()} className="mb-5 grid gap-3 rounded-2xl bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
        <TextInput className="lg:col-span-2" label="Search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, author, ISBN or description" />
        <SelectInput label="Status" value={status} onChange={(e) => set('status', e.target.value)}>
          <option value="">All statuses</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
        </SelectInput>
        <SelectInput label="Category" value={categoryId} onChange={(e) => set('categoryId', e.target.value)}>
          <option value="">All categories</option>
          {categories.data?.items.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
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
          <option value="publishedYear:desc">Year (newest)</option>
        </SelectInput>
        {filtered && (
          <div className="flex items-end">
            <Button
              variant="ghost"
              onClick={() => {
                setQ('');
                navigate('/admin/books', { replace: true });
              }}
            >
              Clear filters
            </Button>
          </div>
        )}
      </form>

      {list.error ? <ErrorNotice error={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.data ? <Loading /> : null}
      {list.data && list.data.items.length === 0 && (
        <EmptyState title={filtered ? 'No books match those filters' : 'No books yet'}>{filtered ? 'Try a broader search.' : 'Add the first title to get started.'}</EmptyState>
      )}
      {list.data && list.data.items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(29,29,31,0.05)]" aria-busy={list.loading}>
            <table className="w-full min-w-[44rem] text-left text-sm">
              <caption className="sr-only">Books in the library, {list.data.total} results</caption>
              <thead className="border-b border-[#f0f0f2] text-xs uppercase tracking-wide text-[#6e6e73]">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Book
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Category
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Updated
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f0f2]">
                {list.data.items.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3">
                      <Link to={`/admin/books/${b.id}`} className="flex items-center gap-3 focus-visible:outline-2 focus-visible:outline-[#0a58ca]">
                        {b.thumbUrl ? (
                          <img src={assetUrl(b.thumbUrl)!} alt="" loading="lazy" className="h-14 w-11 flex-none rounded-md object-cover" />
                        ) : (
                          <span className="h-14 w-11 flex-none rounded-md bg-[#ededf0]" aria-hidden="true" />
                        )}
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {b.title} {b.featured && <span title="Featured" aria-label="Featured">★</span>}
                          </span>
                          <span className="block truncate text-xs text-[#6e6e73]">{b.authors.map((a) => a.name).join(', ') || 'No author'}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-[#3a3a3c]">{b.category?.name ?? '—'}</td>
                    <td className="px-4 py-3">
                      <Badge tone={b.status === 'published' ? 'green' : b.status === 'draft' ? 'amber' : 'neutral'}>{b.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-[#6e6e73]">{formatDate(b.updatedAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" className="px-3 py-1.5" onClick={() => navigate(`/admin/books/${b.id}`)} aria-label={`Edit ${b.title}`}>
                          Edit
                        </Button>
                        {can('books:feature') && (
                          <Button variant="ghost" className="px-3 py-1.5" onClick={() => toggleFeatured(b)} aria-pressed={b.featured} aria-label={`${b.featured ? 'Unfeature' : 'Feature'} ${b.title}`}>
                            {b.featured ? 'Unfeature' : 'Feature'}
                          </Button>
                        )}
                        {can('books:delete') && (
                          <Button variant="ghost" className="px-3 py-1.5 text-[#b3261e]" onClick={() => setToDelete(b)} aria-label={`Delete ${b.title}`}>
                            Delete
                          </Button>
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

      <ConfirmDialog open={toDelete !== null} title="Delete this book?" confirmLabel="Delete book" danger busy={busy} onConfirm={confirmDelete} onClose={() => !busy && setToDelete(null)}>
        <p>
          “{toDelete?.title}” will be removed from the library, along with its cover image. This cannot be undone. To hide it instead, set its status to <strong>Archived</strong>.
        </p>
      </ConfirmDialog>
    </>
  );
}
