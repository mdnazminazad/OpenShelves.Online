import { useCallback, useState } from 'react';
import { Button, cx } from './ui';

/** What one round of uploads has done so far. It starts when files are queued and ends when the admin dismisses it. */
export interface Batch {
  /** files queued in this round, and their bytes */
  total: number;
  bytes: number;
  /** files that arrived safely, and their bytes */
  done: number;
  doneBytes: number;
}

export const EMPTY_BATCH: Batch = { total: 0, bytes: 0, done: 0, doneBytes: 0 };

/** the part of a queued file the bar needs */
interface Queued {
  file: { size: number };
  progress: number;
  phase: 'waiting' | 'uploading' | 'error';
}

/** Keeps the totals for the overall bar next to the list of queued files */
export function useBatch() {
  const [batch, setBatch] = useState<Batch>(EMPTY_BATCH);
  const added = useCallback((files: Array<{ size: number }>, finishedBefore: boolean) => {
    const bytes = files.reduce((n, f) => n + f.size, 0);
    // a finished round is replaced by the new one; an unfinished one grows
    setBatch((b) => (finishedBefore ? { total: files.length, bytes, done: 0, doneBytes: 0 } : { ...b, total: b.total + files.length, bytes: b.bytes + bytes }));
  }, []);
  const arrived = useCallback((file: { size: number }) => setBatch((b) => ({ ...b, done: b.done + 1, doneBytes: b.doneBytes + file.size })), []);
  const dropped = useCallback((file: { size: number }) => setBatch((b) => ({ ...b, total: Math.max(0, b.total - 1), bytes: Math.max(0, b.bytes - file.size) })), []);
  const reset = useCallback(() => setBatch(EMPTY_BATCH), []);
  return { batch, added, arrived, dropped, reset };
}

const mb = (n: number) => (n >= 1024 * 1024 * 1024 ? `${(n / 1024 / 1024 / 1024).toFixed(2)} GB` : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** The overall progress of everything queued: a bar while files are going up, then a clear "finished" (or "some failed") message */
export function BatchProgress({ noun, batch, queue, onDismiss, afterwards }: { noun: string; batch: Batch; queue: Queued[]; onDismiss: () => void; afterwards: string }) {
  if (batch.total === 0) return null;
  const failed = queue.filter((q) => q.phase === 'error').length;
  const pending = queue.length - failed;
  const inFlight = queue.reduce((n, q) => n + (q.phase === 'uploading' ? q.progress * q.file.size : 0), 0);
  const sent = Math.min(batch.bytes, batch.doneBytes + inFlight);
  const pct = batch.bytes > 0 ? Math.min(100, Math.round((sent / batch.bytes) * 100)) : 100;
  const finished = pending === 0;
  const ok = finished && failed === 0;
  const plural = (n: number) => `${n} ${noun}${n === 1 ? '' : 's'}`;

  return (
    <section aria-label="Upload progress" className={cx('mb-6 rounded-2xl p-4 adm-clay-sm', ok ? 'bg-[var(--a-ok-bg,#e8f5ec)]' : 'bg-white')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold" role="status" aria-live="polite">
          {ok
            ? `Upload complete: ${plural(batch.done)} uploaded`
            : finished
              ? `Finished with problems: ${batch.done} of ${plural(batch.total)} uploaded, ${failed} failed`
              : `Uploading ${plural(batch.total)}: ${batch.done} done, ${pending} to go`}
        </p>
        <div className="flex items-center gap-3">
          <span className="text-sm tabular-nums text-[var(--a-ink2)]">
            {mb(sent)} of {mb(batch.bytes)} · {pct}%
          </span>
          {finished && (
            <Button variant="ghost" className="px-3 py-1" onClick={onDismiss}>
              Dismiss
            </Button>
          )}
        </div>
      </div>
      <div className="mt-3 h-3 overflow-hidden rounded-full bg-[var(--a-sunk)]" role="progressbar" aria-label="Overall upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className={cx('h-full motion-safe:transition-[width]', failed > 0 && finished ? 'bg-[var(--a-bad)]' : 'adm-fill')} style={{ width: `${pct}%` }} />
      </div>
      {ok && <p className="mt-2 text-sm text-[var(--a-ink2)]">{afterwards}</p>}
      {finished && failed > 0 && <p className="mt-2 text-sm text-[var(--a-bad)]">Retry or remove the failed files in the list below.</p>}
    </section>
  );
}
