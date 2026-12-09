import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, del, get, patch, post, type Author, type Category } from '../api';
import { useAuth } from '../auth';
import { Link } from '../router';
import { Button, Card, ConfirmDialog, EmptyState, ErrorNotice, Loading, PageHeader, TextArea, TextInput, useLoad, useToast } from '../ui';

type Item = { id: string; name: string; books: number; description: string | null };

/** Authors and categories share one screen: a list, an add form, inline edit, and guarded delete */
export function TaxonomyPage({ kind }: { kind: 'authors' | 'categories' }) {
  const { can } = useAuth();
  const toast = useToast();
  const manage = can('taxonomy:manage');
  const noun = kind === 'authors' ? 'author' : 'category';
  const Noun = noun[0]!.toUpperCase() + noun.slice(1);

  const list = useLoad(async () => {
    const res = await get<{ items: Array<Author | Category> }>(`/${kind}`);
    return res.items.map<Item>((i) => ({ id: i.id, name: i.name, books: i.books, description: 'bio' in i ? i.bio : i.description }));
  }, [kind]);

  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [toDelete, setToDelete] = useState<Item | null>(null);
  const textKey = kind === 'authors' ? 'bio' : 'description';

  useEffect(() => {
    document.title = `${kind === 'authors' ? 'Authors' : 'Categories'} · BookNest Admin`;
    setName('');
    setText('');
    setEditing(null);
    setError('');
  }, [kind]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { name, [textKey]: text.trim() || null };
      if (editing) await patch(`/${kind}/${editing.id}`, body);
      else await post(`/${kind}`, body);
      toast(editing ? `${Noun} updated.` : `${Noun} added.`);
      setName('');
      setText('');
      setEditing(null);
      list.reload();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.name ?? err.message) : 'Something went wrong.');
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
      <PageHeader title={kind === 'authors' ? 'Authors' : 'Categories'} description={kind === 'authors' ? 'Everyone credited on a book.' : 'The genres and shelves that books belong to.'} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {list.error ? <ErrorNotice error={list.error} onRetry={list.reload} /> : null}
          {list.loading && !list.data ? <Loading /> : null}
          {list.data && list.data.length === 0 && <EmptyState title={`No ${kind} yet`} />}
          {list.data && list.data.length > 0 && (
            <div className="overflow-x-auto rounded-2xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(29,29,31,0.05)]">
              <table className="w-full min-w-[28rem] text-left text-sm">
                <caption className="sr-only">{kind}</caption>
                <thead className="border-b border-[#f0f0f2] text-xs uppercase tracking-wide text-[#6e6e73]">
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
                <tbody className="divide-y divide-[#f0f0f2]">
                  {list.data.map((i) => (
                    <tr key={i.id}>
                      <th scope="row" className="px-4 py-3 font-medium">
                        {i.name}
                        {i.description && <span className="block max-w-md truncate text-xs font-normal text-[#6e6e73]">{i.description}</span>}
                      </th>
                      <td className="px-4 py-3">
                        <Link to={`/admin/books?${kind === 'authors' ? 'authorId' : 'categoryId'}=${i.id}`} className="text-[#0a58ca] underline">
                          {i.books}
                        </Link>
                      </td>
                      {manage && (
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              className="px-3 py-1.5"
                              aria-label={`Edit ${i.name}`}
                              onClick={() => {
                                setEditing(i);
                                setName(i.name);
                                setText(i.description ?? '');
                                setError('');
                              }}
                            >
                              Edit
                            </Button>
                            <Button variant="ghost" className="px-3 py-1.5 text-[#b3261e]" aria-label={`Delete ${i.name}`} onClick={() => setToDelete(i)}>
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
              <TextArea label={kind === 'authors' ? 'Short bio' : 'Description'} value={text} onChange={(e) => setText(e.target.value)} className="" maxLength={kind === 'authors' ? 2000 : 500} />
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
