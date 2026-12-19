import { useState } from 'react';
import { ApiError, del, get, post } from './api';
import { Button, ConfirmDialog, TextInput, useToast } from './ui';

/**
 * Works through the list one page at a time with the single-item routes, for a server that does not have "delete all" yet
 * (the same result, only slower). Returns how many were removed.
 */
async function oneByOne(noun: 'book' | 'comic', base: string, scope: 'library' | 'trash'): Promise<number> {
  let affected = 0;
  for (let round = 0; round < 200; round++) {
    const query = noun === 'book' ? { pageSize: 100, trash: scope === 'trash' ? 'only' : 'none' } : { pageSize: 100, status: scope === 'trash' ? 'trash' : 'all' };
    const { items } = await get<{ items: Array<{ id: string }> }>(base, query);
    if (!items.length) break;
    const ids = items.map((x) => x.id);
    if (noun === 'book' && scope === 'library') {
      const res = await post<{ affected: number }>(`${base}/bulk`, { ids, action: 'delete' });
      affected += res.affected;
      if (!res.affected) break;
    } else {
      for (const id of ids) {
        await del(scope === 'trash' ? `${base}/${id}/permanent` : `${base}/${id}`);
        affected++;
      }
    }
  }
  return affected;
}

/**
 * The "Delete all" button for books and comics.
 * In the library it moves everything to the trash (or erases it when the trash is switched off); in the trash it erases everything for good.
 * Because it is so large, the admin has to type DELETE before it goes ahead.
 */
export function DeleteAll({ noun, path, scope, toTrash = true, onDone }: { noun: 'book' | 'comic'; path: string; scope: 'library' | 'trash'; toTrash?: boolean; onDone: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const forever = scope === 'trash' || !toTrash;
  const plural = `${noun}s`;

  function close() {
    if (busy) return;
    setOpen(false);
    setTyped('');
    setProblem('');
  }

  async function run() {
    if (typed.trim().toUpperCase() !== 'DELETE') return setProblem('Type DELETE to confirm.');
    setBusy(true);
    try {
      const res = await post<{ affected: number }>(path, { scope }).catch(async (err) => {
        // an older server has no "delete all": remove them one page at a time instead
        if (err instanceof ApiError && err.status === 404) return { affected: await oneByOne(noun, path.replace(/\/delete-all$/, ''), scope) };
        throw err;
      });
      toast(forever ? `Deleted ${res.affected} ${res.affected === 1 ? noun : plural} for good.` : `Moved ${res.affected} ${res.affected === 1 ? noun : plural} to the trash.`);
      setOpen(false);
      setTyped('');
      setProblem('');
      onDone();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : `Could not delete the ${plural}.`, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete all
      </Button>
      <ConfirmDialog
        open={open}
        title={forever ? `Delete every ${noun} for good?` : `Move every ${noun} to the trash?`}
        confirmLabel={busy ? 'Deleting…' : 'Delete all'}
        danger
        busy={busy}
        onConfirm={run}
        onClose={close}
      >
        <div className="space-y-3">
          {forever ? (
            <p>
              Every {noun} {scope === 'trash' ? 'in the trash' : 'in the library'}, with {noun === 'book' ? 'its files and cover' : 'its pages, cover and uploaded file'}, is erased. <strong>This cannot be undone.</strong>
            </p>
          ) : (
            <p>
              Every {noun} in the library disappears from the site and goes to the trash. You can restore {plural} from the Trash tab, or delete them for good there.
            </p>
          )}
          <TextInput label="Type DELETE to confirm" value={typed} onChange={(e) => (setTyped(e.target.value), setProblem(''))} error={problem} autoComplete="off" />
        </div>
      </ConfirmDialog>
    </>
  );
}
