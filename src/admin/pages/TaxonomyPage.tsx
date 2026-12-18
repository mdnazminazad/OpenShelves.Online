import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, del, get, patch, post, type Author, type Category, type Tag } from '../api';
import { useAuth } from '../auth';
import { Link } from '../router';
import { Button, Card, ConfirmDialog, EmptyState, ErrorNotice, Loading, PageHeader, SelectInput, TextArea, TextInput, useLoad, useToast } from '../ui';

type Item = { id: string; name: string; books: number; description: string | null; parentId?: string | null };

/** Authors and categories share one screen: a list, an add form, inline edit, and guarded delete */
export function TaxonomyPage({ kind }: { kind: 'authors' | 'categories' | 'tags' }) {
  const { can } = useAuth();
  const toast = useToast();
  const manage = can('taxonomy:manage');
  const noun = kind === 'authors' ? 'author' : kind === 'tags' ? 'tag' : 'category';
  const Noun = noun[0]!.toUpperCase() + noun.slice(1);

  const list = useLoad(async () => {
    const res = await get<{ items: Array<Author | Category | Tag> }>(`/${kind}`);
    return res.items.map<Item>((i) => ({ id: i.id, name: i.name, books: i.books, description: 'bio' in i ? i.bio : 'description' in i ? i.description : null, parentId: 'parentId' in i ? i.parentId : undefined }));
  }, [kind]);

  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [parentId, setParentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [toDelete, setToDelete] = useState<Item | null>(null);
  const textKey = kind === 'authors' ? 'bio' : 'description';

  useEffect(() => {
    document.title = `${kind === 'authors' ? 'Authors' : kind === 'tags' ? 'Tags' : 'Categories'} · OpenShelves Admin`;
    setName('');
    setText('');
    setParentId('');
    setEditing(null);
    setError('');
  }, [kind]);

  // sub-categories sit one level deep; offered only when the server knows about them
  const all = list.data ?? [];
  const nests = kind === 'categories' && all.some((i) => i.parentId !== undefined);
  const hasChildren = Boolean(editing && all.some((i) => i.parentId === editing.id));
  const parents = all.filter((i) => !i.parentId && i.id !== editing?.id);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = kind === 'tags' ? { name } : { name, [textKey]: text.trim() || null, ...(nests ? { parentId: parentId || null } : {}) };
      if (editing) await patch(`/${kind}/${editing.id}`, body);
      else await post(`/${kind}`, body);
      toast(editing ? `${Noun} updated.` : `${Noun} added.`);
      setName('');
      setText('');
      // the chosen parent stays, so several sub-categories can be added in a row
      if (editing) setParentId('');
      setEditing(null);
      list.reload();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.name ?? err.fields.parentId ?? err.message) : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setBusy(true);
    try {
      await del(`/${kind}/${toDelete.id}`);
      toast(`${Noun} deleted.`);
      setToDelete(null);
      list.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not delete.', 'error');
      setToDelete(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={kind === 'authors' ? 'Authors' : kind === 'tags' ? 'Tags' : 'Categories'} description={kind === 'authors' ? 'Everyone credited on a book.' : kind === 'tags' ? 'Free-form labels, such as “cosy” or “book-club pick”. A book can have many.' : 'The genres and shelves that books belong to.'} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {list.error ? <ErrorNotice error={list.error} onRetry={list.reload} /> : null}
          {list.loading && !list.data ? <Loading /> : null}
          {list.data && list.data.length === 0 && <EmptyState title={`No ${kind} yet`} />}
          {list.data && list.data.length > 0 && (
            <div className="overflow-x-auto rounded-2xl bg-white adm-clay-sm">
              <table className="w-full min-w-[28rem] text-left text-sm">
                <caption className="sr-only">{kind}</caption>
                <thead className="border-b border-[var(--a-line)] text-xs uppercase tracking-wide text-[var(--a-ink2)]">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Name
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Books
                    </th>
                    {manage && (
                      <th scope="col" className="px-4 py-3 text-right font-medium">
                        Actions
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--a-line)]">
                  {list.data.map((i) => (
                    <tr key={i.id}>
                      <th scope="row" className={`px-4 py-3 ${i.parentId ? 'pl-10 font-normal' : 'font-medium'}`}>
                        {i.parentId && <span aria-hidden="true" className="mr-2 text-[var(--a-ink2)]">↳</span>}
                        {i.name}
                        {i.parentId && <span className="sr-only"> (sub-category)</span>}
                        {i.description && <span className="block max-w-md truncate text-xs font-normal text-[var(--a-ink2)]">{i.description}</span>}
                      </th>
                      <td className="px-4 py-3">
                        <Link to={`/admin/books?${kind === 'authors' ? 'authorId' : kind === 'tags' ? 'tagId' : 'categoryId'}=${i.id}`} className="text-[var(--a-jade-ink)] underline">
                          {i.books}
                        </Link>
                      </td>
                      {manage && (
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1">
                            {nests && !i.parentId && (
                              <Button
                                variant="ghost"
                                className="whitespace-nowrap px-3 py-1.5"
                                aria-label={`Add a sub-category under ${i.name}`}
                                onClick={() => {
                                  setEditing(null);
                                  setName('');
                                  setText('');
                                  setError('');
                                  setParentId(i.id);
                                  document.querySelector<HTMLInputElement>('#taxonomy-form + form input')?.focus();
                                }}
                              >
                                Add sub
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              className="px-3 py-1.5"
                              aria-label={`Edit ${i.name}`}
                              onClick={() => {
                                setEditing(i);
                                setName(i.name);
                                setText(i.description ?? '');
                                setParentId(i.parentId ?? '');
                                setError('');
                              }}
                            >
                              Edit
                            </Button>
                            <Button variant="ghost" className="px-3 py-1.5 text-[var(--a-bad)]" aria-label={`Delete ${i.name}`} onClick={() => setToDelete(i)}>
                              Delete
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {manage && (
          <Card aria-labelledby="taxonomy-form" className="h-fit">
            <h2 id="taxonomy-form" className="mb-4 text-base font-semibold">
              {editing ? `Edit ${noun}` : `Add ${noun === 'author' ? 'an' : 'a'} ${noun}`}
            </h2>
            <form onSubmit={submit} noValidate className="space-y-4">
              <TextInput label="Name" required value={name} onChange={(e) => setName(e.target.value)} error={error} maxLength={kind === 'authors' ? 160 : 100} />
              {nests && (
                <SelectInput label="Parent category" value={parentId} onChange={(e) => setParentId(e.target.value)} disabled={hasChildren} hint={hasChildren ? 'It has sub-categories, so it stays at the top level.' : 'Choose one to make this a sub-category.'}>
                  <option value="">None (top level)</option>
                  {parents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </SelectInput>
              )}
              {kind !== 'tags' && <TextArea label={kind === 'authors' ? 'Short bio' : 'Description'} value={text} onChange={(e) => setText(e.target.value)} className="" maxLength={kind === 'authors' ? 2000 : 500} />}
              <div className="flex gap-2">
                <Button type="submit" loading={busy} disabled={!name.trim()}>
                  {editing ? 'Save' : `Add ${noun}`}
                </Button>
                {editing && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setEditing(null);
                      setName('');
                      setText('');
                      setParentId('');
                      setError('');
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </Card>
        )}
      </div>

      <ConfirmDialog open={toDelete !== null} title={`Delete ${noun}?`} confirmLabel="Delete" danger busy={busy} onConfirm={confirmDelete} onClose={() => !busy && setToDelete(null)}>
        <p>
          “{toDelete?.name}” will be removed.
          {toDelete && toDelete.books > 0 ? ` It is used by ${toDelete.books} book${toDelete.books === 1 ? '' : 's'}, so the server will refuse until those are changed.` : ''}
        </p>
      </ConfirmDialog>
    </>
  );
}
