import { useState } from 'react';
import { ApiError, post } from './api';
import { Button, ConfirmDialog, TextInput, useToast } from './ui';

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
      const res = await post<{ affected: number }>(path, { scope });
      toast(forever ? `Deleted ${res.affected} ${res.affected === 1 ? noun : plural} for good.` : `Moved ${res.affected} ${res.affected === 1 ? noun : plural} to the trash.`);
      setOpen(false);
      setTyped('');
      setProblem('');
      onDone();
    } catch (err) {
      const stale = err instanceof ApiError && (err.status === 404 || err.code === 'not_found');
      toast(stale ? 'The server has not been updated with Delete all yet. Upload the new server files in cPanel, then try again.' : err instanceof ApiError ? err.message : `Could not delete the ${plural}.`, 'error');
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
