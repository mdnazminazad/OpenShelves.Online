import { useState, type DragEvent } from 'react';
import { get, type DocumentList } from '../api';
import { readDropped, scanFolder, splitSelection, uploadedKey, type DroppedEntry, type FoundBook, type PickedFile } from '../folderScan';
import { Badge, Button, ConfirmDialog, cx, formatDateTime } from '../ui';

/** the server accepts this many uploads an hour (routes/documents.ts) */
const PER_HOUR = 200;

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const PROBLEM = { too_large: 'Too large to upload', empty: 'Empty file' } as const;
const DUPLICATE = { uploaded: 'Already uploaded', copy: 'Same file in another folder' } as const;

/** names and sizes of everything uploaded before, to point it out in the list */
async function alreadyUploaded() {
  const keys = new Set<string>();
  for (let page = 1; page <= 50; page++) {
    const res = await get<DocumentList>('/documents', { bucket: 'all', page, pageSize: 100 });
    for (const d of res.items) keys.add(uploadedKey(d.originalName, d.bytes));
    if (res.items.length === 0 || page * 100 >= res.total) break;
  }
  return keys;
}

function view(file: File) {
  const url = URL.createObjectURL(file);
  window.open(url, '_blank', 'noopener');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Pick a folder, see every book inside it, tick the ones to upload; the rest go to the panel's trash */
export function FolderImport({ maxMb, onUpload }: { maxMb: number; onUpload: (files: File[]) => void }) {
  const [books, setBooks] = useState<FoundBook[]>([]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [trash, setTrash] = useState<FoundBook[]>([]);
  const [filter, setFilter] = useState('');
  const [searching, setSearching] = useState(false);
  const [summary, setSummary] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  async function search(read: () => Promise<PickedFile[]>) {
    setSearching(true);
    setSummary('');
    try {
      const files = await read();
      const uploaded = await alreadyUploaded().catch(() => new Set<string>());
      const found = scanFolder(files, { maxBytes: maxMb * 1024 * 1024, uploaded });
      const folders = new Set(found.books.map((b) => b.folder)).size;
      setBooks(found.books);
      setTicked(new Set());
      setTrash([]);
      setFilter('');
      setSummary(`Found ${found.books.length} ${found.books.length === 1 ? 'book' : 'books'} in ${folders} ${folders === 1 ? 'folder' : 'folders'}.${found.ignored ? ` ${found.ignored} other ${found.ignored === 1 ? 'file is' : 'files are'} not a PDF and was left out.` : ''}`);
    } catch {
      setSummary('That folder could not be read. Try choosing it with the button.');
    } finally {
      setSearching(false);
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    // the entries must be taken before the first await, or the browser empties the list
    const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry() as unknown as DroppedEntry | null).filter((x): x is DroppedEntry => x !== null);
    if (entries.length) void search(() => readDropped(entries));
  };

  const shown = books.filter((b) => `${b.folder}/${b.name}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const split = splitSelection(books, ticked, PER_HOUR);
  const chosen = split.upload.length + split.later.length;

  const toggle = (key: string) =>
    setTicked((t) => {
      const next = new Set(t);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  function upload() {
    onUpload(split.upload.map((b) => b.file));
    setTrash((t) => [...t, ...split.trash]);
    setBooks(split.later);
    setConfirming(false);
    setSummary(`${split.upload.length} added to the upload list below. Keep this page open until they finish.`);
  }

  return (
    <section
      aria-labelledby="folder-import"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      className={cx('mb-6 rounded-3xl bg-white p-6 adm-clay-sm', dragOver && 'outline-2 outline-dashed outline-[var(--a-ink)]')}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="folder-import" className="text-lg font-semibold">
            Add a whole folder
          </h2>
          <p className="text-sm text-[var(--a-ink2)]">Choose or drop a folder. Every PDF in it, and in the folders inside it, is listed for you to tick. Nothing is uploaded before you say so.</p>
        </div>
        <input
          id="folder-files"
          type="file"
          multiple
          className="sr-only"
          ref={(el) => el?.setAttribute('webkitdirectory', '')}
          onChange={(e) => {
            const files = [...(e.target.files ?? [])].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
            e.target.value = '';
            if (files.length) void search(async () => files);
          }}
        />
        <label htmlFor="folder-files" className="inline-flex cursor-pointer items-center rounded-full adm-solid px-6 py-3 text-sm font-medium text-white focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--a-jade-ink)]">
          {searching ? 'Searching…' : 'Choose a folder'}
        </label>
      </div>

      {summary && (
        <p role="status" className="mt-4 text-sm font-medium">
          {summary}
        </p>
      )}

      {books.length > 0 && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <label htmlFor="folder-filter" className="sr-only">
              Search the found books
            </label>
            <input id="folder-filter" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search by name or folder" className="min-w-0 flex-1 rounded-full border border-[var(--a-line)] px-4 py-2 text-sm" />
            <Button variant="secondary" className="px-4 py-2" onClick={() => setTicked((t) => new Set([...t, ...shown.filter((b) => !b.problem && !b.duplicate).map((b) => b.key)]))}>
              Tick all new
            </Button>
            <Button variant="ghost" className="px-4 py-2" onClick={() => setTicked(new Set())}>
              Untick all
            </Button>
          </div>

          <ul className="mt-3 max-h-[28rem] divide-y divide-[var(--a-line)] overflow-y-auto rounded-2xl border border-[var(--a-line)]" aria-label="Books found in the folder">
            {shown.map((b) => (
              <li key={b.key} className="flex items-center gap-3 px-4 py-3">
                <input type="checkbox" id={`found-${b.key}`} checked={ticked.has(b.key)} disabled={Boolean(b.problem)} onChange={() => toggle(b.key)} className="h-5 w-5 flex-none cursor-pointer disabled:cursor-not-allowed" />
                <label htmlFor={`found-${b.key}`} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block truncate font-medium">{b.name.replace(/\.pdf$/i, '')}</span>
                  <span className="block truncate text-xs text-[var(--a-ink2)]">
                    {b.folder || 'No folder'} · {size(b.file.size)} · changed {formatDateTime(new Date(b.file.lastModified).toISOString())}
                  </span>
                </label>
                {b.problem && <Badge tone="red">{PROBLEM[b.problem]}</Badge>}
                {!b.problem && b.duplicate && <Badge tone="amber">{DUPLICATE[b.duplicate]}</Badge>}
                <Button variant="ghost" className="px-3 py-1" onClick={() => view(b.file)} aria-label={`View ${b.name}`}>
                  View
                </Button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-4 py-6 text-center text-sm text-[var(--a-ink2)]">No book matches that search.</li>}
          </ul>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--a-ink2)]">
              {chosen} ticked · {split.trash.length} unticked will go to the trash
              {split.later.length > 0 && ` · only ${PER_HOUR} can be uploaded an hour, so ${split.later.length} stay here for later`}
            </p>
            <Button onClick={() => setConfirming(true)} disabled={split.upload.length === 0}>
              Upload {split.upload.length} ticked
            </Button>
          </div>
        </>
      )}

      {trash.length > 0 && (
        <details className="mt-4 rounded-2xl border border-[var(--a-line)] px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">Trash ({trash.length})</summary>
          <ul className="mt-2 max-h-64 divide-y divide-[var(--a-line)] overflow-y-auto">
            {trash.map((b) => (
              <li key={b.key} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{b.key}</span>
                <Button
                  variant="ghost"
                  className="px-3 py-1"
                  onClick={() => {
                    setTrash((t) => t.filter((x) => x.key !== b.key));
                    setBooks((list) => [...list, b].sort((x, y) => x.key.localeCompare(y.key)));
                  }}
                >
                  Put back
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="ghost" className="mt-2 px-3 py-1 text-[var(--a-bad)]" onClick={() => setTrash([])}>
            Empty trash
          </Button>
        </details>
      )}

      <ConfirmDialog open={confirming} title={`Upload ${split.upload.length} ${split.upload.length === 1 ? 'book' : 'books'}?`} confirmLabel="Upload" onConfirm={upload} onClose={() => setConfirming(false)}>
        <p>
          {split.trash.length > 0 ? `The other ${split.trash.length} go to the trash on this page, where you can put them back. ` : ''}
          Your files on this computer are not moved or deleted.
        </p>
      </ConfirmDialog>
    </section>
  );
}
