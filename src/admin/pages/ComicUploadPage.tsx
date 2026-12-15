import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { ApiError, api, get, post, uploadFile } from '../api';
import { UPLOAD_LABEL, fmtBytes, uploadBusy, type ComicList, type UploadRow, type UploadStatus } from '../comicApi';
import { Link } from '../router';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorNotice, Loading, PageHeader, cx, formatDateTime, useToast } from '../ui';

const STEP: Record<UploadStatus, number> = { queued: 1, reading: 2, building_pages: 3, generating_cover: 4, ready: 5, failed: 5 };
const tone = (s: UploadStatus) => (s === 'ready' ? 'green' : s === 'failed' ? 'red' : s === 'queued' ? 'neutral' : 'blue') as 'green' | 'red' | 'neutral' | 'blue';

interface Local {
  key: string;
  file: File;
  progress: number;
  phase: 'waiting' | 'uploading' | 'error';
  error?: string;
  abort?: () => void;
}

/** Upload one or many comics (PDF, CBZ, CBR, ZIP of pages), watch them being read, and open each draft to review */
export function ComicUploadPage() {
  const toast = useToast();
  const [items, setItems] = useState<UploadRow[] | null>(null);
  const [limits, setLimits] = useState<ComicList['limits']>({ maxMb: 300, maxPages: 600, maxFiles: 20, extensions: ['.pdf', '.cbz', '.cbr', '.zip'], ocr: false });
  const [error, setError] = useState<unknown>(null);
  const [local, setLocal] = useState<Local[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [confirm, setConfirm] = useState<UploadRow | null>(null);
  const [announce, setAnnounce] = useState('');
  const localRef = useRef(local);
  localRef.current = local;
  const lastStatus = useRef<Record<string, string>>({});

  useEffect(() => {
    document.title = 'Upload comics · OpenShelves Admin';
    get<ComicList>('/comics', { pageSize: 1 })
      .then((r) => setLimits(r.limits))
      .catch(() => undefined);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await get<{ items: UploadRow[] }>('/comics/uploads');
      setItems(res.items);
      setError(null);
      for (const u of res.items) {
        const prev = lastStatus.current[u.id];
        if (prev && prev !== u.status && (u.status === 'ready' || u.status === 'failed')) setAnnounce(`${u.originalName}: ${UPLOAD_LABEL[u.status]}`);
        lastStatus.current[u.id] = u.status;
      }
    } catch (err) {
      setError(err);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const active = (items?.some((u) => uploadBusy(u.status)) ?? false) || local.some((l) => l.phase !== 'error');
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(t);
  }, [active, refresh]);

  // send the waiting files, two at a time
  useEffect(() => {
    const uploading = local.filter((l) => l.phase === 'uploading').length;
    for (const item of local.filter((l) => l.phase === 'waiting').slice(0, Math.max(0, 2 - uploading))) {
      const up = uploadFile<{ duplicate: { name: string } | null }>('/comics/upload', item.file, (p) => setLocal((ls) => ls.map((l) => (l.key === item.key ? { ...l, progress: p } : l))));
      setLocal((ls) => ls.map((l) => (l.key === item.key ? { ...l, phase: 'uploading', abort: up.abort } : l)));
      up.promise
        .then((res) => {
          setLocal((ls) => ls.filter((l) => l.key !== item.key));
          if (res.duplicate) toast(`“${item.file.name}” looks like a file you already uploaded (“${res.duplicate.name}”).`, 'error');
          void refresh();
        })
        .catch((err) => {
          if (err instanceof ApiError && err.code === 'aborted') return setLocal((ls) => ls.filter((l) => l.key !== item.key));
          setLocal((ls) => ls.map((l) => (l.key === item.key ? { ...l, phase: 'error', error: err instanceof ApiError ? err.message : 'The upload failed.' } : l)));
        });
    }
  }, [local, refresh, toast]);

  function addFiles(files: FileList | File[]) {
    const all = [...files];
    const accepted: Local[] = [];
    const rejected: string[] = [];
    for (const file of all.slice(0, limits.maxFiles)) {
      const ext = (/\.[a-z0-9]+$/i.exec(file.name)?.[0] ?? '').toLowerCase();
      if (!limits.extensions.includes(ext)) rejected.push(`${file.name}: not a PDF, CBZ, CBR or ZIP`);
      else if (file.size > limits.maxMb * 1024 * 1024) rejected.push(`${file.name}: larger than ${limits.maxMb} MB`);
      else if (file.size === 0) rejected.push(`${file.name}: the file is empty`);
      else accepted.push({ key: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, progress: 0, phase: 'waiting' });
    }
    if (all.length > limits.maxFiles) rejected.push(`Only ${limits.maxFiles} files can be added at a time; the rest were skipped.`);
    if (accepted.length) setLocal((ls) => [...ls, ...accepted]);
    if (rejected.length) toast(rejected.join(' · '), 'error');
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  async function rebuild(u: UploadRow) {
    if (!u.comicId) return;
    try {
      await post(`/comics/${u.comicId}/reprocess`, { mode: 'full' });
      toast(`Reading “${u.originalName}” again.`);
      void refresh();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not retry.', 'error');
    }
  }
  async function remove(u: UploadRow) {
    if (!u.comicId) return setConfirm(null);
    try {
      await api('DELETE', `/comics/${u.comicId}`);
      await api('DELETE', `/comics/${u.comicId}/permanent`);
      toast(`Removed “${u.originalName}”.`);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not remove it.', 'error');
    }
    setConfirm(null);
    void refresh();
  }

  return (
    <>
      <PageHeader
        title="Upload comics"
        description="Add one or many comics. Each is read in the background: title, series, issue, credits, publisher, date, genre, language, pages and a cover are filled in where the file says so, and anything it does not say is left blank and marked for review. Nothing is published: every comic starts as a private draft."
        actions={
          <Link to="/admin/comics" className="text-sm text-[var(--a-jade-ink)] underline">
            Back to comics
          </Link>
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
        <p className="text-lg font-semibold">Drop comic files here</p>
        <p className="mt-1 text-sm text-[var(--a-ink2)]">
          PDF, CBZ, CBR, or a ZIP of numbered page images. Up to {limits.maxFiles} files at a time, {limits.maxMb} MB and {limits.maxPages} pages each.
          {limits.ocr ? ' Covers and credit pages are read with OCR when a file has no metadata.' : ''}
        </p>
        <input id="comic-files" type="file" accept={limits.extensions.join(',')} multiple className="sr-only" onChange={(e) => (e.target.files && addFiles(e.target.files), (e.target.value = ''))} />
        <label htmlFor="comic-files" className="mt-5 inline-flex cursor-pointer items-center rounded-full adm-solid px-6 py-3 text-sm font-medium text-white hover:bg-black has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--a-jade-ink)]">
          Choose comic files
        </label>
        <p className="mt-3 text-xs text-[var(--a-ink2)]">Only upload comics you have the right to publish. You will be asked to confirm that before one can go live.</p>
      </div>

      {local.length > 0 && (
        <ul className="mb-6 space-y-2" aria-label="Files being uploaded">
          {local.map((l) => (
            <li key={l.key} className="rounded-2xl bg-white p-4 adm-clay-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{l.file.name}</span>
                  <span className="text-xs text-[var(--a-ink2)]">{fmtBytes(l.file.size)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={l.phase === 'error' ? 'red' : 'blue'}>{l.phase === 'error' ? 'Failed' : l.phase === 'waiting' ? 'Waiting' : UPLOAD_LABEL.uploading}</Badge>
                  {l.phase === 'error' ? (
                    <>
                      <Button variant="secondary" className="px-3 py-1" onClick={() => setLocal((ls) => ls.map((x) => (x.key === l.key ? { ...x, phase: 'waiting', progress: 0, error: undefined } : x)))}>
                        Retry
                      </Button>
                      <Button variant="ghost" className="px-3 py-1 text-[var(--a-bad)]" onClick={() => setLocal((ls) => ls.filter((x) => x.key !== l.key))}>
                        Remove
                      </Button>
                    </>
                  ) : (
                    <Button variant="ghost" className="px-3 py-1" onClick={() => (l.abort?.(), setLocal((ls) => ls.filter((x) => x.key !== l.key)))}>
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

      <h2 className="mb-3 text-lg font-semibold">Recent uploads</h2>
      {error ? <ErrorNotice error={error} onRetry={refresh} /> : null}
      {!items && !error && <Loading />}
      {items && items.length === 0 && <EmptyState title="No uploads yet">Drop a comic above to start.</EmptyState>}
      {items && items.length > 0 && (
        <ul className="space-y-3" aria-label="Uploaded comics">
          {items.map((u) => {
            const pagesPct = u.status === 'building_pages' && u.pageCount ? u.pagesDone / u.pageCount : 0;
            return (
              <li key={u.id} className="rounded-2xl bg-white p-4 adm-clay-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="min-w-0 max-w-full truncate font-medium">{u.comicTitle ?? u.originalName}</p>
                      <Badge tone={tone(u.status)}>{UPLOAD_LABEL[u.status]}</Badge>
                      {u.status === 'ready' && u.needsReviewCount > 0 && <Badge tone="amber">{u.needsReviewCount} to check</Badge>}
                      {u.comicDeleted && <Badge tone="red">In trash</Badge>}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[var(--a-ink2)]">
                      {u.originalName} · {u.format.toUpperCase()} · {fmtBytes(u.bytes)}
                      {u.pageCount ? ` · ${u.pageCount} pages` : ''} · {formatDateTime(u.createdAt)}
                    </p>
                    {uploadBusy(u.status) && (
                      <div className="mt-3" role="progressbar" aria-label={UPLOAD_LABEL[u.status]} aria-valuemin={0} aria-valuemax={5} aria-valuenow={STEP[u.status]}>
                        <div className="h-2 overflow-hidden rounded-full bg-[var(--a-sunk)]">
                          <div className="h-full adm-fill motion-safe:transition-[width]" style={{ width: `${((STEP[u.status] - 1 + pagesPct) / 5) * 100}%` }} />
                        </div>
                        <p className="mt-1 text-xs text-[var(--a-ink2)]">
                          {UPLOAD_LABEL[u.status]}
                          {u.status === 'building_pages' && u.pageCount ? ` · page ${u.pagesDone} of ${u.pageCount}` : ''}…
                        </p>
                      </div>
                    )}
                    {u.status === 'failed' && (
                      <p role="alert" className="mt-2 text-sm text-[var(--a-bad)]">
                        {u.error ?? 'This file could not be read.'}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {u.status === 'ready' && u.comicId && !u.comicDeleted && (
                      <Link to={`/admin/comics/${u.comicId}`} className="rounded-full adm-solid px-4 py-2 text-sm font-medium text-white hover:bg-black">
                        Review draft
                      </Link>
                    )}
                    {u.status === 'failed' && u.hasSource && !u.comicDeleted && (
                      <Button variant="secondary" className="px-4 py-2" onClick={() => rebuild(u)}>
                        Retry
                      </Button>
                    )}
                    {!uploadBusy(u.status) && u.status === 'failed' && !u.comicDeleted && (
                      <Button variant="ghost" className="px-3 py-2 text-[var(--a-bad)]" onClick={() => setConfirm(u)} aria-label={`Remove ${u.originalName}`}>
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog open={confirm !== null} title="Remove this upload?" confirmLabel="Remove" danger onConfirm={() => confirm && remove(confirm)} onClose={() => setConfirm(null)}>
        <p>“{confirm?.originalName}” and the empty draft made from it are deleted for good.</p>
      </ConfirmDialog>
    </>
  );
}
