import { useEffect, useRef, useState } from 'react';
import { ApiError, assetUrl, get, patch, api, type Book } from '../api';
import { Link } from '../router';
import { Badge, Button, EmptyState, ErrorNotice, Loading, PageHeader, useLoad, useToast } from '../ui';
import { STATUS_LABEL, statusTone } from './BooksPage';

/** Featured books in the order they appear on the public site. Drag a row, or use the arrow buttons. */
export function FeaturedPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => get<{ items: Book[] }>('/books/featured'), []);
  const [items, setItems] = useState<Book[]>([]);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [announce, setAnnounce] = useState('');
  const saving = useRef(false);

  useEffect(() => {
    document.title = 'Featured order · OpenShelves Admin';
  }, []);
  useEffect(() => {
    if (data) setItems(data.items);
  }, [data]);

  async function persist(next: Book[], previous: Book[]) {
    setItems(next);
    saving.current = true;
    try {
      await api('PUT', '/books/featured-order', { body: { ids: next.map((b) => b.id) } });
      toast('Order saved.');
    } catch (err) {
      setItems(previous);
      toast(err instanceof ApiError ? err.message : 'Could not save the order.', 'error');
    } finally {
      saving.current = false;
    }
  }

  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [b] = next.splice(from, 1);
    next.splice(to, 0, b!);
    setAnnounce(`${b!.title} moved to position ${to + 1} of ${next.length}`);
    void persist(next, items);
  };

  async function unfeature(b: Book) {
    try {
      await patch(`/books/${b.id}`, { featured: false });
      toast(`“${b.title}” is no longer featured.`);
      reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not update the book.', 'error');
    }
  }

  return (
    <>
      <PageHeader title="Featured order" description="The first books here lead the library page. Drag to reorder, or use the arrows." actions={<Link to="/admin/books?featured=true" className="text-sm text-[var(--a-jade-ink)] underline">Manage in the book list</Link>} />
      <p className="sr-only" role="status" aria-live="assertive">
        {announce}
      </p>
      {error ? <ErrorNotice error={error} onRetry={reload} /> : null}
      {loading && !data ? <Loading /> : null}
      {data && items.length === 0 && <EmptyState title="No featured books yet">Feature a book from the book list and it will appear here.</EmptyState>}
      {items.length > 0 && (
        <ol className="space-y-2" aria-label="Featured books, in display order">
          {items.map((b, i) => (
            <li
              key={b.id}
              draggable
              onDragStart={(e) => {
                setDragging(i);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', b.id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (over !== i) setOver(i);
              }}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragging !== null) move(dragging, i);
                setDragging(null);
                setOver(null);
              }}
              className={`flex items-center gap-3 rounded-2xl bg-white p-3 adm-clay-sm ${dragging === i ? 'opacity-40' : ''} ${over === i && dragging !== null && dragging !== i ? 'ring-2 ring-[var(--a-jade-ink)]' : ''}`}
            >
              <span aria-hidden="true" className="cursor-grab select-none px-1 text-xl text-[var(--a-ink2)]" title="Drag to reorder">
                ⋮⋮
              </span>
              <span className="w-6 text-center text-sm font-semibold tabular-nums text-[var(--a-ink2)]">{i + 1}</span>
              {b.thumbUrl ? <img src={assetUrl(b.thumbUrl)!} alt="" className="h-14 w-11 flex-none rounded-md object-cover" draggable={false} /> : <span className="h-14 w-11 flex-none rounded-md bg-[var(--a-sunk)]" aria-hidden="true" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{b.title}</span>
                <span className="block truncate text-xs text-[var(--a-ink2)]">{b.authors.map((a) => a.name).join(', ') || 'No author'}</span>
              </span>
              <Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status]}</Badge>
              <span className="flex flex-none gap-1">
                <Button variant="ghost" className="px-3 py-1.5" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${b.title} up`}>
                  ↑
                </Button>
                <Button variant="ghost" className="px-3 py-1.5" disabled={i === items.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${b.title} down`}>
                  ↓
                </Button>
                <Button variant="ghost" className="px-3 py-1.5 text-[var(--a-bad)]" onClick={() => unfeature(b)} aria-label={`Remove ${b.title} from featured`}>
                  Remove
                </Button>
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-4 text-xs text-[var(--a-ink2)]">Books that are drafts, archived or in the trash don't show on the public site even if they stay in this list.</p>
    </>
  );
}
