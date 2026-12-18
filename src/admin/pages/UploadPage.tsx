import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { ApiError, api, assetUrl, get, post, uploadFile, type DocumentItem, type DocumentList, type DocumentStatus } from '../api';
import { useAuth } from '../auth';
import { DeleteAll } from '../DeleteAll';
import { Link, navigate, useQueryState } from '../router';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorNotice, Loading, PageHeader, cx, formatDateTime, useLoad, useToast } from '../ui';
import { BatchProgress, useBatch } from '../BatchProgress';
import { FolderImport } from './FolderImport';

/** What each stage is called on screen, and how far along it is */
export const STATUS_LABEL: Record<DocumentStatus | 'uploading', string> = {
  uploading: 'Uploading',
  queued: 'Queued',
  extracting: 'Extracting text',
  analyzing: 'Analyzing metadata',
  generating_cover: 'Generating cover',
  ready: 'Ready for review',
  failed: 'Failed',
};
const STEP: Record<DocumentStatus | 'uploading', number> = { uploading: 0, queued: 1, extracting: 2, analyzing: 3, generating_cover: 4, ready: 5, failed: 5 };
const tone = (s: DocumentStatus | 'uploading') => (s === 'ready' ? 'green' : s === 'failed' ? 'red' : s === 'queued' ? 'neutral' : 'blue') as 'green' | 'red' | 'neutral' | 'blue';
const busy = (s: DocumentStatus) => s !== 'ready' && s !== 'failed';

const fmtSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

interface Local {
  key: string;
  file: File;
  progress: number;
  phase: 'waiting' | 'uploading' | 'error';
  error?: string;
  abort?: () => void;
}

const BUCKETS = [
  ['all', 'All'],
  ['processing', 'Processing'],
  ['needs_review', 'Needs review'],
  ['failed', 'Failed'],
  ['created', 'Drafts created'],
] as const;

/** Upload book PDFs, watch them being read, and open each result for review */
export function UploadPage() {
  const toast = useToast();
  const { can } = useAuth();
  const settings = useLoad(() => get<{ softDelete: boolean }>('/settings').catch(() => ({ softDelete: true })), []);
  const [params, setParams] = useQueryState();
  const bucket = (params.get('bucket') ?? 'all') as (typeof BUCKETS)[number][0];
  const [list, setList] = useState<DocumentList | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [local, setLocal] = useState<Local[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [confirm, setConfirm] = useState<DocumentItem | null>(null);
  const [announce, setAnnounce] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const localRef = useRef(local);
  localRef.current = local;
  const lastStatus = useRef<Record<string, string>>({});
  const { batch, added, arrived, dropped, reset } = useBatch();

  const limits = list?.limits ?? { maxMb: 100, maxPages: 1000, maxFiles: 20 };

  useEffect(() => {
    document.title = 'Upload books · OpenShelves Admin';
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await get<DocumentList>('/documents', { bucket, pageSize: 40 });
      setList(res);
      setError(null);
      // tell screen-reader users when a file finishes
      for (const d of res.items) {
        const prev = lastStatus.current[d.id];
        if (prev && prev !== d.status && (d.status === 'ready' || d.status === 'failed')) setAnnounce(`${d.originalName}: ${STATUS_LABEL[d.status]}`);
        lastStatus.current[d.id] = d.status;
      }
    } catch (err) {
      setError(err);
    }
  }, [bucket]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // poll while anything is being read
  const active = (list?.items.some((d) => busy(d.status)) ?? false) || local.some((l) => l.phase !== 'error');
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(t);
  }, [active, refresh]);

  // upload the waiting files, two at a time
  useEffect(() => {
    const uploading = local.filter((l) => l.phase === 'uploading').length;
    const next = local.filter((l) => l.phase === 'waiting').slice(0, Math.max(0, 2 - uploading));
    for (const item of next) {
      const up = uploadFile<{ document: DocumentItem; duplicate: { name: string } | null }>('/documents', item.file, (p) => setLocal((ls) => ls.map((l) => (l.key === item.key ? { ...l, progress: p } : l))));
      setLocal((ls) => ls.map((l) => (l.key === item.key ? { ...l, phase: 'uploading', abort: up.abort } : l)));
      up.promise
        .then((res) => {
          setLocal((ls) => ls.filter((l) => l.key !== item.key));
          arrived(item.file);
          if (res.duplicate) toast(`“${item.file.name}” looks like a file you already uploaded (“${res.duplicate.name}”). Check the warning before creating a book.`, 'error');
          void refresh();
        })
        .catch((err) => {
          if (err instanceof ApiError && err.code === 'aborted') return setLocal((ls) => ls.filter((l) => l.key !== item.key));
          setLocal((ls) => ls.map((l) => (l.key === item.key ? { ...l, phase: 'error', error: err instanceof ApiError ? err.message : 'The upload failed.' } : l)));
        });
    }
  }, [local, refresh, toast, arrived]);

  function addFiles(files: FileList | File[]) {
    const all = [...files];
    const room = Math.max(0, limits.maxFiles - localRef.current.length);
    const accepted: Local[] = [];
    const rejected: string[] = [];
    for (const file of all.slice(0, Math.max(room, 0) || limits.maxFiles)) {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      if (!isPdf) rejected.push(`${file.name}: not a PDF`);
      else if (file.size > limits.maxMb * 1024 * 1024) rejected.push(`${file.name}: larger than ${limits.maxMb} MB`);
      else if (file.size === 0) rejected.push(`${file.name}: the file is empty`);
      else accepted.push({ key: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, progress: 0, phase: 'waiting' });
    }
    if (all.length > limits.maxFiles) rejected.push(`Only ${limits.maxFiles} files can be added at a time; the rest were skipped.`);
    if (accepted.length) {
      added(accepted.map((a) => a.file), localRef.current.length === 0);
      setLocal((ls) => [...ls, ...accepted]);
    }
    if (rejected.length) toast(rejected.join(' · '), 'error');
  }

  /** books ticked in the folder panel: already checked there, and not held to the per-drop file count */
  const queue = (files: File[]) => {
    if (files.length === 0) return;
    added(files, localRef.current.length === 0);
    setLocal((ls) => [...ls, ...files.map((file): Local => ({ key: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, progress: 0, phase: 'waiting' }))]);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  async function retry(d: DocumentItem) {
    try {
      await post(`/documents/${d.id}/retry`);
      toast(`Reading “${d.originalName}” again.`);
      void refresh();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not retry.', 'error');
    }
  }

  async function remove(d: DocumentItem) {
    try {
      await api('DELETE', `/documents/${d.id}`);
      toast(`Removed “${d.originalName}”.`);
      setConfirm(null);
      void refresh();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not remove it.', 'error');
      setConfirm(null);
    }
  }

  const counts = list?.counts;

  return (
    <>
      <PageHeader
        title="Upload books"
        description="Add one or many PDFs. Each is read in the background: the title, authors, ISBN, language, pages, year, category and a description are filled in for you, and a cover is made. Nothing is published: every book starts as a draft that you review first."
        actions={
          <>
            {can('books:delete') && <DeleteAll noun="book" path="/books/delete-all" scope="library" toTrash={settings.data?.softDelete ?? true} onDone={() => navigate('/admin/books')} />}
            <Link to="/admin/books" className="text-sm text-[var(--a-jade-ink)] underline">
              Back to books
            </Link>
          </>
        }
      />
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={cx('mb-6 rounded-3xl border-2 border-dashed p-8 text-center transition-colors sm:p-12', dragOver ? 'border-[var(--a-ink)] bg-white' : 'border-[var(--a-line)] bg-white/60')}
      >
        <p className="text-lg font-semibold">Drop PDF files here</p>
        <p className="mt-1 text-sm text-[var(--a-ink2)]">
          or choose them from your computer. Up to {limits.maxFiles} files at a time, {limits.maxMb} MB each. Scanned pages with no text can't be read.
        </p>
        <input ref={input} id="pdf-files" type="file" accept="application/pdf,.pdf" multiple className="sr-only" onChange={(e) => (e.target.files && addFiles(e.target.files), (e.target.value = ''))} />
        <label htmlFor="pdf-files" className="mt-5 inline-flex cursor-pointer items-center rounded-full adm-solid px-6 py-3 text-sm font-medium text-white focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--a-jade-ink)] hover:bg-black has-[:focus-visible]:outline-2">
          Choose PDF files
        </label>
      </div>

      <FolderImport maxMb={limits.maxMb} onUpload={queue} />

      <BatchProgress noun="book" batch={batch} queue={local} onDismiss={reset} afterwards="Every PDF is safely uploaded. They are being read in the background: watch their progress in the list below, then review each one." />

      {local.length > 0 && (
        <ul className="mb-6 space-y-2" aria-label="Files being uploaded">
          {local.map((l) => (
            <li key={l.key} className="rounded-2xl bg-white p-4 adm-clay-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{l.file.name}</span>
                  <span className="text-xs text-[var(--a-ink2)]">{fmtSize(l.file.size)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={l.phase === 'error' ? 'red' : 'blue'}>{l.phase === 'error' ? 'Failed' : l.phase === 'waiting' ? 'Waiting' : STATUS_LABEL.uploading}</Badge>
                  {l.phase === 'error' ? (
                    <>
                      <Button variant="secondary" className="px-3 py-1" onClick={() => setLocal((ls) => ls.map((x) => (x.key === l.key ? { ...x, phase: 'waiting', progress: 0, error: undefined } : x)))}>
                        Retry
                      </Button>
                      <Button variant="ghost" className="px-3 py-1 text-[var(--a-bad)]" onClick={() => (dropped(l.file), setLocal((ls) => ls.filter((x) => x.key !== l.key)))}>
                        Remove
                      </Button>
                    </>
                  ) : (
                    <Button variant="ghost" className="px-3 py-1" onClick={() => (l.abort?.(), dropped(l.file), setLocal((ls) => ls.filter((x) => x.key !== l.key)))}>
                      Cancel
                    </Button>
                  )}
                </span>
              </div>
              {l.phase === 'error' ? (
                <p role="alert" className="mt-2 text-sm text-[var(--a-bad)]">
                  {l.error}
                </p>
              ) : (
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--a-sunk)]" role="progressbar" aria-label={`Uploading ${l.file.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(l.progress * 100)}>
                  <div className="h-full adm-fill transition-[width]" style={{ width: `${Math.round(l.progress * 100)}%` }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <div role="tablist" aria-label="Filter uploads" className="mb-4 flex flex-wrap gap-1.5">
        {BUCKETS.map(([id, label]) => (
          <button key={id} role="tab" type="button" aria-selected={bucket === id} onClick={() => setParams({ bucket: id === 'all' ? undefined : id })} className={cx('cursor-pointer rounded-full px-4 py-2 text-sm font-medium', bucket === id ? 'adm-solid text-white' : 'bg-white text-[var(--a-ink)] hover:bg-[var(--a-sunk)]')}>
            {label}
            {counts && id !== 'all' && counts[id] > 0 && <span className="ml-1.5 opacity-70">{counts[id]}</span>}
          </button>
        ))}
      </div>

      {error ? <ErrorNotice error={error} onRetry={refresh} /> : null}
      {!list && !error && <Loading />}
      {list && list.items.length === 0 && <EmptyState title={bucket === 'all' ? 'No uploads yet' : 'Nothing in this view'}>{bucket === 'all' ? 'Drop a PDF above to start.' : 'Try another tab.'}</EmptyState>}
      {list && list.items.length > 0 && (
        <ul className="space-y-3" aria-label="Uploaded documents">
          {list.items.map((d) => (
            <DocumentRow key={d.id} d={d} onRetry={() => retry(d)} onRemove={() => setConfirm(d)} onReview={() => navigate(`/admin/books/new?document=${d.id}`)} />
          ))}
        </ul>
      )}

      <ConfirmDialog open={confirm !== null} title="Remove this upload?" confirmLabel="Remove" danger onConfirm={() => confirm && remove(confirm)} onClose={() => setConfirm(null)}>
        <p>
          “{confirm?.originalName}” and its stored PDF are removed.{' '}
          {confirm?.bookId ? 'The draft book made from it is kept, along with its cover.' : 'Any cover made for it is removed too.'}
        </p>
      </ConfirmDialog>
    </>
  );
}

function DocumentRow({ d, onRetry, onRemove, onReview }: { d: DocumentItem; onRetry: () => void; onRemove: () => void; onReview: () => void }) {
  const r = d.result;
  const flagged = r ? new Set([...r.missing, ...r.lowConfidence]).size : 0;
  const step = STEP[d.status];
  const created = Boolean(d.reviewedAt && d.bookId);
  return (
    <li className="rounded-2xl bg-white p-4 adm-clay-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
        <div className="flex min-w-0 flex-1 gap-4">
        {d.coverUrl ? <img src={assetUrl(d.coverUrl)!} alt="" className="h-24 w-16 flex-none rounded-lg object-cover" /> : <span className="h-24 w-16 flex-none rounded-lg bg-[var(--a-sunk)]" aria-hidden="true" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 max-w-full truncate font-medium">{r?.title?.value ?? d.originalName}</p>
            {created ? <Badge tone="neutral">Draft created</Badge> : <Badge tone={tone(d.status)}>{STATUS_LABEL[d.status]}</Badge>}
            {d.status === 'ready' && !created && flagged > 0 && <Badge tone="amber">{flagged} to check</Badge>}
          </div>
          <p className="mt-0.5 truncate text-xs text-[var(--a-ink2)]">
            {d.originalName} · {fmtSize(d.bytes)}
            {d.pageCount ? ` · ${d.pageCount} pages` : ''} · {formatDateTime(d.createdAt)}
          </p>

          {busy(d.status) && (
            <div className="mt-3" role="progressbar" aria-label={STATUS_LABEL[d.status]} aria-valuemin={0} aria-valuemax={5} aria-valuenow={step}>
              <div className="h-2 overflow-hidden rounded-full bg-[var(--a-sunk)]">
                <div className="h-full adm-fill motion-safe:transition-[width]" style={{ width: `${(step / 5) * 100}%` }} />
              </div>
              <p className="mt-1 text-xs text-[var(--a-ink2)]">{STATUS_LABEL[d.status]}…</p>
            </div>
          )}

          {d.status === 'failed' && (
            <p role="alert" className="mt-2 text-sm text-[var(--a-bad)]">
              {d.error ?? 'This file could not be read.'}
            </p>
          )}

          {d.status === 'ready' && r && (
            <p className="mt-1.5 text-sm text-[var(--a-ink)]">
              {r.authors ? `By ${r.authors.value.map((a) => a.name).join(', ')}. ` : 'No author found. '}
              {r.category ? `${r.category.value.name}. ` : ''}
              {r.cover ? (r.cover.source === 'pdf' ? 'Cover taken from page one.' : 'Cover generated.') : 'No cover made.'}
            </p>
          )}

          {d.duplicateOf && (
            <p role="note" className="mt-2 rounded-xl bg-[var(--a-warn-bg)] px-3 py-2 text-sm text-[var(--a-warn)]">
              This looks like a file you already uploaded (“{d.duplicateOf.name}”). Creating another book from it would make a duplicate.
              {d.duplicateOf.bookId && (
                <>
                  {' '}
                  <Link to={`/admin/books/${d.duplicateOf.bookId}`} className="underline">
                    Open that book
                  </Link>
                  .
                </>
              )}
            </p>
          )}
          {r?.isbnTakenBy && (
            <p role="note" className="mt-2 rounded-xl bg-[var(--a-warn-bg)] px-3 py-2 text-sm text-[var(--a-warn)]">
              A book with this ISBN already exists:{' '}
              <Link to={`/admin/books/${r.isbnTakenBy.id}`} className="underline">
                {r.isbnTakenBy.title}
              </Link>
              .
            </p>
          )}
        </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {d.status === 'ready' && !created && (
            <Button onClick={onReview} className="px-4 py-2">
              Review and create draft
            </Button>
          )}
          {created && d.bookId && (
            <Link to={`/admin/books/${d.bookId}`} className="rounded-full border border-[var(--a-line)] px-4 py-2 text-sm font-medium hover:bg-[var(--a-sunk-soft)]">
              Open book
            </Link>
          )}
          {(d.status === 'failed' || d.status === 'ready') && d.hasSource && (
            <Button variant="secondary" className="px-4 py-2" onClick={onRetry}>
              {d.status === 'failed' ? 'Retry' : 'Re-process'}
            </Button>
          )}
          {d.hasSource && (
            <a href={assetUrl(`/api/v1/admin/documents/${d.id}/file`)!} className="rounded-full px-3 py-2 text-sm text-[var(--a-jade-ink)] underline">
              PDF
            </a>
          )}
          {!busy(d.status) && (
            <Button variant="ghost" className="px-3 py-2 text-[var(--a-bad)]" onClick={onRemove} aria-label={`Remove ${d.originalName}`}>
              Remove
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}
