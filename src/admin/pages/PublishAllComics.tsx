import { useCallback, useEffect, useState } from 'react';
import { ApiError, get, patch } from '../api';
import { LICENSE_LABEL, type ComicAccess, type ComicList, type ComicRow, type LicenseType } from '../comicApi';
import { Button, ConfirmDialog, SelectInput, useToast } from '../ui';

const ACCESS_CHOICE: Record<ComicAccess, string> = {
  public: 'Everyone',
  registered: 'Signed-up readers only',
  private: 'Nobody yet (kept private)',
};

/** every draft, however many pages of the list that is */
async function fetchDrafts(): Promise<ComicRow[]> {
  const all: ComicRow[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await get<ComicList>('/comics', { status: 'draft', sort: 'title', pageSize: 100, page });
    all.push(...res.items);
    if (all.length >= res.total || !res.items.length) break;
  }
  return all;
}

const isReady = (c: ComicRow) => c.pageCount > 0 && (!c.source || c.source.status === 'ready');

/**
 * Publishes every draft comic that has finished processing, asking once for what publishing needs: the licence, who may read,
 * and the confirmation that the admin has the right to publish them. `signature` changes when an upload changes state.
 */
export function PublishAllComics({ signature, onDone }: { signature: string; onDone: () => void }) {
  const toast = useToast();
  const [drafts, setDrafts] = useState<ComicRow[]>([]);
  const [open, setOpen] = useState(false);
  const [license, setLicense] = useState<LicenseType | ''>('');
  const [access, setAccess] = useState<ComicAccess>('public');
  const [confirmed, setConfirmed] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState<number | null>(null);

  const load = useCallback(() => {
    fetchDrafts()
      .then(setDrafts)
      .catch(() => undefined);
  }, []);
  useEffect(() => load(), [load, signature]);

  const ready = drafts.filter(isReady);
  const waiting = drafts.length - ready.length;
  const busy = done !== null;

  async function publishAll() {
    if (!license) return setProblem('Choose how you hold the rights.');
    if (!confirmed) return setProblem('Tick the box to confirm you may publish these.');
    setProblem('');
    const failed: string[] = [];
    let published = 0;
    setDone(0);
    // one at a time: each is checked by the server, and one refusal does not stop the rest
    for (const c of ready) {
      try {
        await patch(`/comics/${c.id}`, { status: 'published', licenseType: license, rightsConfirmed: true, access });
        published++;
      } catch (err) {
        failed.push(`${c.title}: ${err instanceof ApiError ? err.message : 'could not be published'}`);
      }
      setDone(published + failed.length);
    }
    setDone(null);
    setOpen(false);
    setConfirmed(false);
    if (published) toast(`Published ${published} comic${published === 1 ? '' : 's'}.`);
    if (failed.length) toast(failed.slice(0, 3).join(' · ') + (failed.length > 3 ? ` · and ${failed.length - 3} more` : ''), 'error');
    load();
    onDone();
  }

  if (!drafts.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-3">
      {waiting > 0 && (
        <span className="text-xs text-[var(--a-ink2)]">
          {waiting} still processing or unreadable
        </span>
      )}
      <Button disabled={!ready.length} onClick={() => (setProblem(''), setOpen(true))}>
        Publish all ({ready.length})
      </Button>

      <ConfirmDialog
        open={open}
        title={`Publish ${ready.length} comic${ready.length === 1 ? '' : 's'}?`}
        confirmLabel={busy ? `Publishing ${done} of ${ready.length}` : 'Publish all'}
        busy={busy}
        onConfirm={publishAll}
        onClose={() => !busy && setOpen(false)}
      >
        <div className="space-y-4">
          <ul className="max-h-32 overflow-y-auto rounded-xl bg-[var(--a-sunk)] px-3 py-2 text-xs" aria-label="Comics that will be published">
            {ready.map((c) => (
              <li key={c.id} className="truncate">
                {c.title}
              </li>
            ))}
          </ul>
          <SelectInput label="Licence (used where a comic has none yet)" value={license} onChange={(e) => setLicense(e.target.value as LicenseType | '')}>
            <option value="">Choose…</option>
            {(Object.keys(LICENSE_LABEL) as LicenseType[]).map((k) => (
              <option key={k} value={k}>
                {LICENSE_LABEL[k]}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Who can read them" value={access} onChange={(e) => setAccess(e.target.value as ComicAccess)}>
            {(Object.keys(ACCESS_CHOICE) as ComicAccess[]).map((k) => (
              <option key={k} value={k}>
                {ACCESS_CHOICE[k]}
              </option>
            ))}
          </SelectInput>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>I confirm that I have permission to publish every comic listed here.</span>
          </label>
          {problem && (
            <p role="alert" className="text-[var(--a-bad)]">
              {problem}
            </p>
          )}
        </div>
      </ConfirmDialog>
    </div>
  );
}
