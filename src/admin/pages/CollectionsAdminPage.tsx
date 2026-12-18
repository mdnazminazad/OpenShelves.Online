import { useEffect, useState } from 'react';
import { ApiError, del, get, patch, post } from '../api';
import { useAuth } from '../auth';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorNotice, Loading, PageHeader, SelectInput, TextArea, TextInput, formatDate, useDebounced, useLoad, useToast } from '../ui';

interface Row {
  id: string;
  slug: string;
  title: string;
  status: 'draft' | 'published' | 'hidden';
  items: number;
  owner: string | null;
  updatedAt: string;
}
interface Item {
  kind: 'book' | 'comic';
  itemId: string;
  title: string;
  note: string | null;
}
interface Detail {
  id: string;
  slug: string;
  title: string;
  intro: string | null;
  status: 'draft' | 'published' | 'hidden';
  owner: { name: string; email: string } | null;
  items: Item[];
}

const TONE = { draft: 'neutral', published: 'green', hidden: 'red' } as const;

/** Themed shelves with an editorial intro; readers' shared collections show here too, so they can be hidden */
export function CollectionsAdminPage() {
  const { can } = useAuth();
  const toast = useToast();
  const list = useLoad(() => get<{ items: Row[] }>('/collections'), []);
  const [editing, setEditing] = useState<Detail | 'new' | null>(null);
  const [confirm, setConfirm] = useState<Row | null>(null);

  useEffect(() => {
    document.title = 'Collections · OpenShelves Admin';
  }, []);

  async function open(id: string) {
    try {
      setEditing(await get<Detail>(`/collections/${id}`));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not open it.', 'error');
    }
  }

  if (editing) {
    return (
      <CollectionEditor
        initial={editing === 'new' ? null : editing}
        onClose={(changed) => {
          setEditing(null);
          if (changed) list.reload();
        }}
      />
    );
  }
  return (
    <>
      <PageHeader title="Collections" description="Themed shelves such as “Rainy weekend reads” or “Award winners”, with an introduction you write. Each has its own shareable address at /collections/name." actions={can('books:update') && <Button onClick={() => setEditing('new')}>New collection</Button>} />
      {list.error ? <ErrorNotice error={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.data && <Loading />}
      {list.data && list.data.items.length === 0 && <EmptyState title="No collections yet">Create the first one.</EmptyState>}
      {list.data && list.data.items.length > 0 && (
        <ul className="space-y-3">
          {list.data.items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 adm-clay-sm">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className="cursor-pointer truncate font-medium underline-offset-4 hover:underline" onClick={() => void open(c.id)}>
                    {c.title}
                  </button>
                  <Badge tone={TONE[c.status]}>{c.status[0]!.toUpperCase() + c.status.slice(1)}</Badge>
                  {c.owner && <Badge tone="blue">Reader: {c.owner}</Badge>}
                </div>
                <p className="text-xs text-[var(--a-ink2)]">
                  {c.items} {c.items === 1 ? 'title' : 'titles'} · /collections/{c.slug} · {formatDate(c.updatedAt)}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {c.owner && can('books:update') && (
                  <Button
                    variant="secondary"
                    className="px-4 py-2"
                    onClick={async () => {
                      try {
                        await patch(`/collections/${c.id}/moderate`, { status: c.status === 'hidden' ? 'published' : 'hidden' });
                        list.reload();
                      } catch (err) {
                        toast(err instanceof ApiError ? err.message : 'Could not change it.', 'error');
                      }
                    }}
                  >
                    {c.status === 'hidden' ? 'Show again' : 'Hide'}
                  </Button>
                )}
                {!c.owner && (
                  <Button variant="secondary" className="px-4 py-2" onClick={() => void open(c.id)}>
                    Edit
                  </Button>
                )}
                {can('books:delete') && (
                  <Button variant="ghost" className="px-3 py-2 text-[var(--a-bad)]" onClick={() => setConfirm(c)}>
                    Delete
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={confirm !== null}
        title="Delete this collection?"
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await del(`/collections/${confirm.id}`);
            toast(`Deleted “${confirm.title}”.`);
            list.reload();
          } catch (err) {
            toast(err instanceof ApiError ? err.message : 'Could not delete it.', 'error');
          }
          setConfirm(null);
        }}
        onClose={() => setConfirm(null)}
      >
        <p>“{confirm?.title}” is removed. The books and comics in it stay in the library.</p>
      </ConfirmDialog>
    </>
  );
}

function CollectionEditor({ initial, onClose }: { initial: Detail | null; onClose: (changed: boolean) => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(initial?.title ?? '');
  const [intro, setIntro] = useState(initial?.intro ?? '');
  const [status, setStatus] = useState<Detail['status']>(initial?.status ?? 'draft');
  const [items, setItems] = useState<Item[]>(initial?.items ?? []);
  const [term, setTerm] = useState('');
  const q = useDebounced(term.trim(), 250);
  const [found, setFound] = useState<Array<{ kind: 'book' | 'comic'; id: string; title: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!q) {
      setFound([]);
      return;
    }
    get<{ items: Array<{ kind: 'book' | 'comic'; id: string; title: string }> }>('/collections-picker', { q })
      .then((r) => setFound(r.items))
      .catch(() => setFound([]));
  }, [q]);

  const move = (i: number, d: number) =>
    setItems((list) => {
      const next = [...list];
      const j = i + d;
      if (j < 0 || j >= next.length) return list;
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  async function save() {
    if (!title.trim()) return setError('Give the collection a name.');
    setSaving(true);
    setError('');
    const body = { title: title.trim(), intro: intro.trim() || null, status, items: items.map((i) => ({ [i.kind === 'book' ? 'bookId' : 'comicId']: i.itemId, note: i.note || null })) };
    try {
      if (initial) await patch(`/collections/${initial.id}`, body);
      else await post('/collections', body);
      toast('Collection saved.');
      onClose(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        title={initial ? 'Edit collection' : 'New collection'}
        description={initial?.owner ? `Made by the reader ${initial.owner.name}.` : 'Write a short introduction, then add the books and comics that belong together.'}
        actions={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              Back
            </Button>
            <Button onClick={save} loading={saving}>
              Save
            </Button>
          </>
        }
      />
      {error && (
        <p role="alert" className="mb-4 rounded-xl bg-[var(--a-bad-bg)] px-4 py-3 text-sm text-[var(--a-bad)]">
          {error}
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-2xl bg-white p-5 adm-clay-sm">
          <TextInput label="Name" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
          <TextArea label="Introduction" rows={7} value={intro} maxLength={4000} onChange={(e) => setIntro(e.target.value)} hint="Shown above the shelf. Leave a blank line between paragraphs." />
          <SelectInput label="Visibility" value={status} onChange={(e) => setStatus(e.target.value as Detail['status'])}>
            <option value="draft">Draft: only staff can see it</option>
            <option value="published">Published: public at its own address</option>
            <option value="hidden">Hidden: taken off the site</option>
          </SelectInput>
        </div>
        <div className="space-y-4 rounded-2xl bg-white p-5 adm-clay-sm">
          <TextInput label="Add a book or comic" value={term} placeholder="Start typing a title" onChange={(e) => setTerm(e.target.value)} />
          {found.length > 0 && (
            <ul className="max-h-48 divide-y divide-[var(--a-line)] overflow-y-auto rounded-xl border border-[var(--a-line)]" aria-label="Matches">
              {found.map((f) => {
                const has = items.some((i) => i.kind === f.kind && i.itemId === f.id);
                return (
                  <li key={f.kind + f.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="truncate">
                      {f.title} <Badge>{f.kind === 'book' ? 'Book' : 'Comic'}</Badge>
                    </span>
                    <Button variant="secondary" className="px-3 py-1" disabled={has} onClick={() => setItems((l) => [...l, { kind: f.kind, itemId: f.id, title: f.title, note: null }])}>
                      {has ? 'Added' : 'Add'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          <h2 className="text-sm font-semibold">On the shelf ({items.length})</h2>
          {items.length === 0 && <p className="text-sm text-[var(--a-ink2)]">Nothing yet.</p>}
          <ol className="space-y-2">
            {items.map((it, i) => (
              <li key={it.kind + it.itemId} className="rounded-xl border border-[var(--a-line)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-medium">
                    {i + 1}. {it.title} <Badge>{it.kind === 'book' ? 'Book' : 'Comic'}</Badge>
                  </span>
                  <span className="flex gap-1">
                    <Button variant="ghost" className="px-2 py-1" aria-label={`Move ${it.title} up`} onClick={() => move(i, -1)}>
                      ↑
                    </Button>
                    <Button variant="ghost" className="px-2 py-1" aria-label={`Move ${it.title} down`} onClick={() => move(i, 1)}>
                      ↓
                    </Button>
                    <Button variant="ghost" className="px-2 py-1 text-[var(--a-bad)]" aria-label={`Remove ${it.title}`} onClick={() => setItems((l) => l.filter((_, k) => k !== i))}>
                      ×
                    </Button>
                  </span>
                </div>
                <TextInput label="Note (why it is here)" value={it.note ?? ''} maxLength={300} onChange={(e) => setItems((l) => l.map((x, k) => (k === i ? { ...x, note: e.target.value } : x)))} className="mt-2" />
              </li>
            ))}
          </ol>
        </div>
      </div>
    </>
  );
}
