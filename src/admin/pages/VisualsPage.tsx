import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { ApiError, api, del, get, post, put } from '../api';
import { useAuth } from '../auth';
import { drawGlyph } from '../../visuals/glyph';
import { imageUrl } from '../../visuals/heroConfig';
import { ICONS, iconById } from '../../visuals/icons';
import { BUILT_IN_IMAGES, LIMITS, newObject, type Device, type DeviceOverride, type VisualConfig, type VisualKind, type VisualObject } from '../../visuals/types';
import { Badge, Button, Card, ConfirmDialog, ErrorNotice, Field, Loading, PageHeader, SelectInput, TextInput, cx, formatDateTime, useLoad, useToast } from '../ui';

interface VersionRow {
  id: string;
  state: 'published' | 'scheduled';
  publishAt: string | null;
  note: string | null;
  createdAt: string;
  by: string | null;
}
interface VisualsState {
  draft: VisualConfig;
  hasDraft: boolean;
  draftSavedAt: string | null;
  live: { config: VisualConfig; version: string; publishedAt: string | null };
  unpublishedChanges: boolean;
  scheduled: VersionRow[];
  history: VersionRow[];
}

const DEVICES: Array<{ id: Device; label: string; w: number; h: number }> = [
  { id: 'desktop', label: 'Desktop', w: 1280, h: 720 },
  { id: 'tablet', label: 'Tablet', w: 820, h: 900 },
  { id: 'mobile', label: 'Mobile', w: 390, h: 760 },
];

const EMOJI_PICKS = ['📚', '📖', '✨', '☕', '🌙', '🌿', '🕯️', '🔖', '🪶', '💌', '🎧', '🧡'];

export function VisualsPage() {
  const { can } = useAuth();
  const toast = useToast();
  const server = useLoad(() => get<VisualsState>('/visuals'), []);
  const [config, setConfig] = useState<VisualConfig | null>(null);
  const [savedJson, setSavedJson] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>('desktop');
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [publishOpen, setPublishOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [announce, setAnnounce] = useState('');

  const canPublish = can('visuals:publish');

  useEffect(() => {
    document.title = 'Homepage visuals · OpenShelves Admin';
  }, []);
  useEffect(() => {
    if (server.data) {
      setConfig(server.data.draft);
      setSavedJson(JSON.stringify(server.data.draft));
      setSelectedId((id) => id ?? server.data!.draft.objects[0]?.id ?? null);
    }
  }, [server.data]);

  const dirty = config !== null && JSON.stringify(config) !== savedJson;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const selected = config?.objects.find((o) => o.id === selectedId) ?? null;
  const update = (fn: (c: VisualConfig) => VisualConfig) => setConfig((c) => (c ? fn(c) : c));
  const patchObject = (id: string, change: Partial<VisualObject>) => update((c) => ({ ...c, objects: c.objects.map((o) => (o.id === id ? { ...o, ...change } : o)) }));

  const move = (from: number, to: number) => {
    if (!config || to < 0 || to >= config.objects.length || from === to) return;
    update((c) => {
      const objects = [...c.objects];
      const [o] = objects.splice(from, 1);
      objects.splice(to, 0, o!);
      setAnnounce(`${o!.name || 'Object'} moved to position ${to + 1} of ${objects.length}`);
      return { ...c, objects };
    });
  };
  const add = (kind: VisualKind) => {
    const o = newObject(kind);
    update((c) => ({ ...c, objects: [...c.objects, o] }));
    setSelectedId(o.id);
  };
  const duplicate = (o: VisualObject) => {
    const copy = { ...structuredClone(o), id: newObject('image').id, name: `${o.name || 'Object'} copy` };
    update((c) => {
      const i = c.objects.findIndex((x) => x.id === o.id);
      const objects = [...c.objects];
      objects.splice(i + 1, 0, copy);
      return { ...c, objects };
    });
    setSelectedId(copy.id);
  };
  const remove = (id: string) => {
    if (!config) return;
    const i = config.objects.findIndex((o) => o.id === id);
    const next = config.objects.filter((o) => o.id !== id);
    setConfig({ ...config, objects: next });
    setSelectedId(next[Math.min(i, next.length - 1)]?.id ?? null);
  };

  const explain = (err: ApiError) =>
    Object.entries(err.fields).map(([path, msg]) => {
      const m = /objects\.(\d+)\.(.+)$/.exec(path);
      return m ? `${config?.objects[Number(m[1])]?.name || `Object ${Number(m[1]) + 1}`}: ${m[2]} ${msg.toLowerCase()}` : msg;
    });

  async function saveDraft(silent = false) {
    if (!config) return false;
    setSaving(true);
    setProblems([]);
    try {
      await put('/visuals/draft', { config });
      setSavedJson(JSON.stringify(config));
      if (!silent) toast('Draft saved. It is not live yet.');
      return true;
    } catch (err) {
      if (err instanceof ApiError) setProblems(err.fields && Object.keys(err.fields).length ? explain(err) : [err.message]);
      else setProblems(['Could not save the draft.']);
      toast('Could not save. Check the problems listed.', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function publish(publishAt: string | null, note: string) {
    if (dirty && !(await saveDraft(true))) return false;
    try {
      const res = await post<{ scheduled: boolean; publishAt: string | null }>('/visuals/publish', { ...(publishAt ? { publishAt } : {}), ...(note ? { note } : {}) });
      toast(res.scheduled ? `Scheduled for ${formatDateTime(res.publishAt)}.` : 'Published. The homepage now shows this design.');
      server.reload();
      return true;
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not publish.', 'error');
      return false;
    }
  }

  async function reset(alsoPublish: boolean) {
    try {
      const res = await post<{ config: VisualConfig }>('/visuals/reset', { publish: alsoPublish });
      setConfig(res.config);
      setSavedJson(JSON.stringify(res.config));
      setSelectedId(res.config.objects[0]?.id ?? null);
      toast(alsoPublish ? 'Reset to the default design and published.' : 'Draft reset to the default design. Publish to put it live.');
      server.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not reset.', 'error');
    }
  }

  async function loadVersion(id: string) {
    try {
      const res = await post<{ config: VisualConfig }>(`/visuals/restore/${id}`);
      setConfig(res.config);
      setSavedJson(JSON.stringify(res.config));
      setSelectedId(res.config.objects[0]?.id ?? null);
      toast('Loaded into the draft.');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not load that version.', 'error');
    }
  }

  async function cancelScheduled(id: string) {
    try {
      await del(`/visuals/scheduled/${id}`);
      toast('Scheduled change cancelled.');
      server.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not cancel.', 'error');
      server.reload();
    }
  }

  if (server.error) return <ErrorNotice error={server.error} onRetry={server.reload} />;
  if (!config || !server.data) return <Loading />;
  const state = server.data;
  const unpublished = dirty || state.unpublishedChanges;

  return (
    <>
      <PageHeader
        title="Homepage visuals"
        description="Control the floating covers around the homepage headline. Changes show in the live preview straight away; nothing reaches the public site until you publish."
        actions={
          <>
            <Button variant="secondary" onClick={() => setResetOpen(true)}>
              Reset to default
            </Button>
            <Button variant="secondary" onClick={() => saveDraft()} loading={saving} disabled={!dirty}>
              Save draft
            </Button>
            {canPublish ? (
              <Button onClick={() => setPublishOpen(true)} disabled={saving}>
                Publish…
              </Button>
            ) : (
              <span className="text-xs text-[var(--a-ink2)]">Only a Super Admin can publish.</span>
            )}
          </>
        }
      />
      <p className="sr-only" aria-live="assertive">
        {announce}
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="green">Live: {state.live.version === 'default' ? 'default design' : `published ${formatDateTime(state.live.publishedAt)}`}</Badge>
        {unpublished ? <Badge tone="amber">{dirty ? 'Unsaved edits' : 'Draft differs from live'}</Badge> : <Badge tone="neutral">Draft matches live</Badge>}
        {state.scheduled.length > 0 && <Badge tone="blue">{state.scheduled.length} scheduled</Badge>}
        <span className="text-[var(--a-ink2)]">{config.objects.filter((o) => o.enabled).length} of {config.objects.length} objects on</span>
      </div>

      {problems.length > 0 && (
        <div role="alert" className="mb-4 rounded-xl border border-[var(--a-bad-line)] bg-[var(--a-bad-bg)] px-4 py-3 text-sm text-[var(--a-bad)]">
          <p className="font-medium">Fix these, then save again:</p>
          <ul className="mt-1 list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[19rem_minmax(0,1fr)]">
        {/* ---- object list ---- */}
        <Card aria-labelledby="objects-h" className="h-fit xl:sticky xl:top-20">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="objects-h" className="text-base font-semibold">
              Objects
            </h2>
            <span className="text-xs text-[var(--a-ink2)]">
              {config.objects.length}/{LIMITS.maxObjects}
            </span>
          </div>
          <div className="mb-3 flex flex-wrap gap-2">
            {(['image', 'icon', 'emoji'] as VisualKind[]).map((k) => (
              <Button key={k} variant="secondary" className="px-3 py-1.5" disabled={config.objects.length >= LIMITS.maxObjects} onClick={() => add(k)}>
                + {k[0]!.toUpperCase() + k.slice(1)}
              </Button>
            ))}
          </div>
          {config.objects.length === 0 && <p className="rounded-xl bg-[var(--a-sunk-soft)] p-3 text-sm text-[var(--a-ink2)]">No objects: the homepage hero will show only the headline.</p>}
          <ol className="max-h-[32rem] space-y-1.5 overflow-y-auto pr-1" aria-label="Objects, in order">
            {config.objects.map((o, i) => (
              <li
                key={o.id}
                draggable
                onDragStart={(e) => {
                  setDragging(i);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', o.id);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (over !== i) setOver(i);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setOver(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragging !== null) move(dragging, i);
                  setDragging(null);
                  setOver(null);
                }}
                className={cx('rounded-xl border p-1.5', o.id === selectedId ? 'border-[var(--a-ink)] bg-[var(--a-sunk-soft)]' : 'border-[var(--a-line)]', dragging === i && 'opacity-40', over === i && dragging !== null && dragging !== i && 'ring-2 ring-[var(--a-jade-ink)]')}
              >
                <div className="flex items-center gap-2">
                  <span aria-hidden="true" className="cursor-grab select-none px-0.5 text-[var(--a-ink2)]" title="Drag to reorder">
                    ⋮⋮
                  </span>
                  <button type="button" onClick={() => setSelectedId(o.id)} aria-pressed={o.id === selectedId} className={cx('flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg p-1 text-left focus-visible:outline-2 focus-visible:outline-[var(--a-jade-ink)]', !o.enabled && 'opacity-50')}>
                    <Thumb o={o} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{o.name || '(unnamed)'}</span>
                      <span className="block truncate text-xs text-[var(--a-ink2)]">
                        {o.kind} · {o.style}
                      </span>
                    </span>
                  </button>
                  <label className="flex cursor-pointer items-center" title={o.enabled ? 'On' : 'Off'}>
                    <input type="checkbox" role="switch" className="h-4 w-4" checked={o.enabled} onChange={(e) => patchObject(o.id, { enabled: e.target.checked })} aria-label={`Show ${o.name || 'object'} on the homepage`} />
                  </label>
                </div>
                {o.id === selectedId && (
                  <div className="mt-1.5 flex flex-wrap gap-1 border-t border-[var(--a-line)] pt-1.5">
                    <Button variant="ghost" className="px-2 py-1 text-xs" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${o.name} up`}>
                      ↑
                    </Button>
                    <Button variant="ghost" className="px-2 py-1 text-xs" disabled={i === config.objects.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${o.name} down`}>
                      ↓
                    </Button>
                    <Button variant="ghost" className="px-2 py-1 text-xs" disabled={config.objects.length >= LIMITS.maxObjects} onClick={() => duplicate(o)}>
                      Duplicate
                    </Button>
                    <Button variant="ghost" className="px-2 py-1 text-xs text-[var(--a-bad)]" onClick={() => remove(o.id)}>
                      Delete
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </Card>

        <div className="min-w-0 space-y-6">
          <PreviewFrame config={config} device={device} onDevice={setDevice} />
          {selected ? <ObjectEditor key={selected.id} o={selected} onChange={(change) => patchObject(selected.id, change)} /> : <Card>Select an object to edit it, or add one.</Card>}

          {(state.scheduled.length > 0 || state.history.length > 0) && (
            <Card aria-labelledby="hist-h">
              <h2 id="hist-h" className="mb-3 text-base font-semibold">
                Scheduled and published versions
              </h2>
              <ul className="divide-y divide-[var(--a-line)] text-sm">
                {state.scheduled.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span>
                      <Badge tone="blue">Scheduled</Badge> goes live {formatDateTime(v.publishAt)}
                      {v.by && <span className="text-[var(--a-ink2)]"> · {v.by}</span>}
                      {v.note && <span className="text-[var(--a-ink2)]"> · “{v.note}”</span>}
                    </span>
                    <span className="flex gap-1">
                      <Button variant="ghost" className="px-3 py-1" onClick={() => loadVersion(v.id)}>
                        Load into draft
                      </Button>
                      {canPublish && (
                        <Button variant="ghost" className="px-3 py-1 text-[var(--a-bad)]" onClick={() => cancelScheduled(v.id)}>
                          Cancel
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
                {state.history.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span>
                      <Badge tone={v.id === state.live.version ? 'green' : 'neutral'}>{v.id === state.live.version ? 'Live' : 'Earlier'}</Badge> {formatDateTime(v.publishAt)}
                      {v.by && <span className="text-[var(--a-ink2)]"> · {v.by}</span>}
                      {v.note && <span className="text-[var(--a-ink2)]"> · “{v.note}”</span>}
                    </span>
                    <Button variant="ghost" className="px-3 py-1" onClick={() => loadVersion(v.id)}>
                      Load into draft
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <PublishDialog open={publishOpen} dirty={dirty} onClose={() => setPublishOpen(false)} onPublish={publish} />
      <ResetDialog open={resetOpen} canPublish={canPublish} onClose={() => setResetOpen(false)} onReset={reset} />
    </>
  );
}

/* ------------------------------------------------------------------ */

function Thumb({ o }: { o: VisualObject }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (o.kind === 'image' || !ref.current) return;
    const src = drawGlyph(o);
    const ctx = ref.current.getContext('2d')!;
    ref.current.width = 40;
    ref.current.height = 40;
    ctx.clearRect(0, 0, 40, 40);
    const k = Math.min(40 / src.width, 40 / src.height);
    ctx.drawImage(src, (40 - src.width * k) / 2, (40 - src.height * k) / 2, src.width * k, src.height * k);
  }, [o.kind, o.icon, o.emoji, o.color, o.shape]);
  if (o.kind === 'image') return <img src={imageUrl(o.src)} alt="" className="h-10 w-10 flex-none rounded-md bg-[var(--a-sunk)] object-cover" />;
  return <canvas ref={ref} width={40} height={40} className="h-10 w-10 flex-none rounded-md" aria-hidden="true" />;
}

/** The real homepage in a frame: it receives the design as you edit, so what you see is what visitors get */
function PreviewFrame({ config, device, onDevice }: { config: VisualConfig; device: Device; onDevice: (d: Device) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(config);
  latest.current = config;
  const [avail, setAvail] = useState(800);
  const [key, setKey] = useState(0);
  const dev = DEVICES.find((d) => d.id === device)!;
  const scale = Math.min(1, avail / dev.w);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth));
    setAvail(el.clientWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const send = () => frame.current?.contentWindow?.postMessage({ type: 'openshelves-visuals-preview', config: latest.current }, window.location.origin);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.source === frame.current?.contentWindow && (e.data as { type?: string })?.type === 'openshelves-visuals-ready') send();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  // push every change (a moment after the last one, so dragging a slider doesn't rebuild the scene each tick)
  const json = JSON.stringify(config);
  useEffect(() => {
    const t = window.setTimeout(send, 350);
    return () => window.clearTimeout(t);
  }, [json]);

  return (
    <Card aria-labelledby="preview-h">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="preview-h" className="text-base font-semibold">
          Live preview
        </h2>
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Preview size" className="inline-flex rounded-full bg-[var(--a-sunk)] p-1 text-sm font-medium">
            {DEVICES.map((d) => (
              <button key={d.id} type="button" aria-pressed={device === d.id} onClick={() => onDevice(d.id)} className={cx('cursor-pointer rounded-full px-3 py-1', device === d.id ? 'bg-white shadow-sm' : 'text-[var(--a-ink2)]')}>
                {d.label}
              </button>
            ))}
          </div>
          <Button variant="ghost" className="px-3 py-1.5" onClick={() => setKey((k) => k + 1)}>
            Restart
          </Button>
        </div>
      </div>
      <div ref={box} className="overflow-hidden rounded-xl border border-[var(--a-line)] bg-[var(--a-sunk-soft)]">
        <div style={{ height: dev.h * scale, width: dev.w * scale, margin: '0 auto' }}>
          <iframe
            key={key + device}
            ref={frame}
            src="/?visualsPreview=1"
            title={`Homepage preview, ${dev.label.toLowerCase()} size`}
            style={{ width: dev.w, height: dev.h, border: 0, transform: `scale(${scale})`, transformOrigin: 'top left' }}
          />
        </div>
      </div>
      <p className="mt-2 text-xs text-[var(--a-ink2)]">
        This is the real homepage at {dev.w}px wide ({dev.label.toLowerCase()} settings apply). Scroll inside the frame to see the swirl settle into the wall of covers. Move the pointer over it to see how covers react.
      </p>
    </Card>
  );
}

/* ------------------------------------------------------------------ */

function Range({ label, value, min, max, step = 0.05, onChange, unit = '', hint }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; unit?: string; hint?: string }) {
  return (
    <Field label={`${label}: ${Number(value.toFixed(2))}${unit}`} hint={hint}>
      {({ id, describedBy }) => (
        <div className="flex items-center gap-3">
          <input id={id} aria-describedby={describedBy} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-2 flex-1 cursor-pointer accent-[var(--a-jade-ink)]" />
          <input aria-label={`${label}, exact value`} type="number" min={min} max={max} step={step} value={value} onChange={(e) => e.target.value !== '' && onChange(Math.min(max, Math.max(min, Number(e.target.value))))} className="w-20 rounded-lg border border-[var(--a-line)] bg-white px-2 py-1.5 text-sm" />
        </div>
      )}
    </Field>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="rounded-xl border border-[var(--a-line)] p-4">
      <legend className="px-2 text-sm font-semibold">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function ObjectEditor({ o, onChange }: { o: VisualObject; onChange: (c: Partial<VisualObject>) => void }) {
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setUploadError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api<{ src: string }>('POST', '/visuals/assets', { form: fd });
      onChange({ src: res.src, kind: 'image', name: o.name === 'New image' ? file.name.replace(/\.[^.]+$/, '') : o.name });
      toast('Image uploaded.');
    } catch (err) {
      setUploadError(err instanceof ApiError ? (err.fields.file ?? err.message) : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  const setDevice = (d: Device, change: Partial<DeviceOverride>) => {
    const next: DeviceOverride = { ...o.responsive[d], ...change };
    for (const k of Object.keys(next) as Array<keyof DeviceOverride>) if (next[k] === undefined) delete next[k];
    onChange({ responsive: { ...o.responsive, [d]: next } });
  };

  return (
    <Card aria-labelledby="edit-h">
      <h2 id="edit-h" className="mb-4 text-base font-semibold">
        Edit “{o.name || 'object'}”
      </h2>
      <div className="space-y-4">
        <Section title="What it shows">
          <TextInput label="Name (for your reference)" value={o.name} maxLength={60} onChange={(e) => onChange({ name: e.target.value })} />
          <SelectInput label="Type" value={o.kind} onChange={(e) => onChange({ kind: e.target.value as VisualKind, src: e.target.value === 'image' ? (o.src ?? BUILT_IN_IMAGES[0]!) : o.src, icon: o.icon ?? 'star', emoji: o.emoji ?? '📚' })}>
            <option value="image">Image (picture or SVG)</option>
            <option value="icon">Icon</option>
            <option value="emoji">Emoji</option>
          </SelectInput>

          {o.kind === 'image' && (
            <div className="sm:col-span-2">
              <p className="mb-1.5 text-sm font-medium">Image</p>
              <ul className="flex max-h-44 flex-wrap gap-2 overflow-y-auto rounded-xl border border-[var(--a-line)] p-2" aria-label="Built-in images">
                {BUILT_IN_IMAGES.map((src) => (
                  <li key={src}>
                    <button type="button" aria-pressed={o.src === src} aria-label={src.split('/').pop()} onClick={() => onChange({ src })} className={cx('cursor-pointer overflow-hidden rounded-lg border-2', o.src === src ? 'border-[var(--a-ink)]' : 'border-transparent')}>
                      <img src={src} alt="" className="h-14 w-11 object-cover" loading="lazy" />
                    </button>
                  </li>
                ))}
                {o.src?.startsWith('media:') && (
                  <li>
                    <button type="button" aria-pressed="true" aria-label="Your uploaded image" className="overflow-hidden rounded-lg border-2 border-[var(--a-ink)]">
                      <img src={imageUrl(o.src)} alt="" className="h-14 w-11 object-cover" />
                    </button>
                  </li>
                )}
              </ul>
              <div className="mt-3">
                <Field label="Or upload your own (PNG, JPEG, WebP, AVIF or a plain SVG, up to 5 MB)" error={uploadError}>
                  {({ id }) => <input id={id} type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/svg+xml,.svg" onChange={upload} disabled={uploading} className="block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-[var(--a-jade)] file:px-4 file:py-2 file:text-sm file:font-medium file:text-[#0e3a2e]" />}
                </Field>
                {uploading && (
                  <p role="status" className="mt-1 text-xs text-[var(--a-ink2)]">
                    Uploading…
                  </p>
                )}
                <p className="mt-1 text-xs text-[var(--a-ink2)]">SVGs are converted to pictures when uploaded; scripts and links in them are refused.</p>
              </div>
            </div>
          )}

          {o.kind === 'icon' && (
            <div className="sm:col-span-2">
              <p className="mb-1.5 text-sm font-medium">Icon</p>
              <ul className="grid grid-cols-6 gap-2 sm:grid-cols-8" aria-label="Icons">
                {ICONS.map((ic) => (
                  <li key={ic.id}>
                    <button type="button" title={ic.label} aria-label={ic.label} aria-pressed={o.icon === ic.id} onClick={() => onChange({ icon: ic.id })} className={cx('grid h-11 w-full cursor-pointer place-items-center rounded-lg border-2', o.icon === ic.id ? 'border-[var(--a-ink)] bg-[var(--a-sunk-soft)]' : 'border-[var(--a-line)]')}>
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        {iconById(ic.id).paths.map((d) => (
                          <path key={d} d={d} />
                        ))}
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {o.kind === 'emoji' && (
            <div className="sm:col-span-2">
              <TextInput label="Emoji" value={o.emoji ?? ''} maxLength={16} onChange={(e) => onChange({ emoji: e.target.value })} hint="Type or paste one emoji." />
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Quick picks">
                {EMOJI_PICKS.map((em) => (
                  <li key={em}>
                    <button type="button" aria-label={`Use ${em}`} onClick={() => onChange({ emoji: em })} className="cursor-pointer rounded-lg border border-[var(--a-line)] px-2.5 py-1.5 text-xl hover:bg-[var(--a-sunk-soft)]">
                      {em}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {o.kind !== 'image' && (
            <Field label="Card colour">
              {({ id }) => (
                <div className="flex items-center gap-2">
                  <input id={id} type="color" value={o.color} onChange={(e) => onChange({ color: e.target.value })} className="h-10 w-14 cursor-pointer rounded-lg border border-[var(--a-line)] bg-white p-1" />
                  <input aria-label="Card colour, hex code" value={o.color} maxLength={7} onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && onChange({ color: e.target.value })} className="w-28 rounded-lg border border-[var(--a-line)] bg-white px-3 py-2 text-sm" />
                </div>
              )}
            </Field>
          )}
          <SelectInput label="Card shape" value={o.shape} onChange={(e) => onChange({ shape: e.target.value as VisualObject['shape'] })}>
            <option value="portrait">Portrait (3:4)</option>
            <option value="tall">Tall (2:3)</option>
            <option value="square">Square</option>
            <option value="landscape">Landscape (4:3)</option>
            <option value="wide">Wide (16:10)</option>
          </SelectInput>
        </Section>

        <Section title="Look">
          <Range label="Size" value={o.size} min={LIMITS.size[0]} max={LIMITS.size[1]} onChange={(size) => onChange({ size })} hint="1 is a standard cover." />
          <Range label="Opacity" value={o.opacity} min={LIMITS.opacity[0]} max={LIMITS.opacity[1]} onChange={(opacity) => onChange({ opacity })} />
          <Range label="Blur" value={o.blur} min={LIMITS.blur[0]} max={LIMITS.blur[1]} onChange={(blur) => onChange({ blur })} hint="Extra soft focus, on top of the depth blur." />
          <Field label="Layer (z-index)" hint="Higher numbers draw in front of lower ones.">
            {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} type="number" min={LIMITS.zIndex[0]} max={LIMITS.zIndex[1]} step={1} value={o.zIndex} onChange={(e) => onChange({ zIndex: Math.round(Math.min(LIMITS.zIndex[1], Math.max(LIMITS.zIndex[0], Number(e.target.value) || 0))) })} className="w-full rounded-xl border border-[var(--a-line)] bg-white px-3.5 py-2.5 text-sm" />}
          </Field>
        </Section>

        <Section title="Motion">
          <SelectInput label="Animation style" value={o.style} onChange={(e) => onChange({ style: e.target.value as VisualObject['style'] })} hint={o.style === 'burst' ? 'Flies out of the centre toward you, then comes round again.' : 'Drifts slowly across the screen, through the headline.'}>
            <option value="burst">Burst: out from the centre</option>
            <option value="drift">Drift: slowly across</option>
          </SelectInput>
          <Field label="Direction">
            {() => (
              <div role="radiogroup" aria-label="Direction" className="flex gap-4 pt-2 text-sm">
                {(
                  [
                    ['cw', 'Clockwise'],
                    ['ccw', 'Anticlockwise (mirrored)'],
                  ] as const
                ).map(([v, l]) => (
                  <label key={v} className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name={`dir-${o.id}`} checked={o.direction === v} onChange={() => onChange({ direction: v })} />
                    {l}
                  </label>
                ))}
              </div>
            )}
          </Field>
          <Range label="Speed" value={o.speed} min={LIMITS.speed[0]} max={LIMITS.speed[1]} onChange={(speed) => onChange({ speed })} hint="1 is normal." />
          <Range label="Rotation speed" value={o.spin} min={LIMITS.spin[0]} max={LIMITS.spin[1]} onChange={(spin) => onChange({ spin })} hint="0 keeps it from turning." />
          <Field label="Heading (degrees)" hint="Which way it sets off. Leave on automatic for the usual spread.">
            {({ id, describedBy }) => (
              <div className="flex items-center gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" checked={o.angle === null} onChange={(e) => onChange({ angle: e.target.checked ? null : 0 })} />
                  Automatic
                </label>
                <input id={id} aria-describedby={describedBy} type="number" min={0} max={360} step={5} disabled={o.angle === null} value={o.angle ?? 0} onChange={(e) => onChange({ angle: Math.min(360, Math.max(0, Number(e.target.value) || 0)) })} className="w-24 rounded-lg border border-[var(--a-line)] bg-white px-2 py-1.5 text-sm disabled:bg-[var(--a-sunk-soft)]" />
              </div>
            )}
          </Field>
        </Section>

        <Section title="Position">
          <Range label="Horizontal shift" value={o.x} min={LIMITS.offset[0]} max={LIMITS.offset[1]} step={1} unit="%" onChange={(x) => onChange({ x })} hint="Positive moves right. % of the screen width." />
          <Range label="Vertical shift" value={o.y} min={LIMITS.offset[0]} max={LIMITS.offset[1]} step={1} unit="%" onChange={(y) => onChange({ y })} hint="Positive moves down. % of the screen height." />
        </Section>

        <fieldset className="rounded-xl border border-[var(--a-line)] p-4">
          <legend className="px-2 text-sm font-semibold">Phones, tablets and desktops</legend>
          <p className="mb-3 text-xs text-[var(--a-ink2)]">Leave a box empty to use the setting above. Hide objects on phones to keep the hero light and the headline readable. The covers never block taps or clicks.</p>
          <div className="grid gap-4 lg:grid-cols-3">
            {DEVICES.slice()
              .reverse()
              .map((d) => {
                const ov = o.responsive[d.id];
                const numField = (key: 'size' | 'speed' | 'x' | 'y', label: string, base: number) => (
                  <label className="block text-xs">
                    <span className="mb-1 block text-[var(--a-ink2)]">{label}</span>
                    <input type="number" step={key === 'x' || key === 'y' ? 1 : 0.05} placeholder={String(Number(base.toFixed(2)))} value={ov[key] ?? ''} onChange={(e) => setDevice(d.id, { [key]: e.target.value === '' ? undefined : Number(e.target.value) })} className="w-full rounded-lg border border-[var(--a-line)] bg-white px-2 py-1.5 text-sm" />
                  </label>
                );
                return (
                  <fieldset key={d.id} className="rounded-xl bg-[var(--a-sunk-soft)] p-3">
                    <legend className="px-1 text-sm font-medium">{d.label}</legend>
                    <label className="mb-3 flex cursor-pointer items-center gap-2 text-sm">
                      <input type="checkbox" role="switch" checked={ov.visible !== false} onChange={(e) => setDevice(d.id, { visible: e.target.checked ? undefined : false })} />
                      Show on {d.label.toLowerCase()}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {numField('size', 'Size', o.size)}
                      {numField('speed', 'Speed', o.speed)}
                      {numField('x', 'Shift X %', o.x)}
                      {numField('y', 'Shift Y %', o.y)}
                    </div>
                  </fieldset>
                );
              })}
          </div>
        </fieldset>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */

function PublishDialog({ open, dirty, onClose, onPublish }: { open: boolean; dirty: boolean; onClose: () => void; onPublish: (publishAt: string | null, note: string) => Promise<boolean> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'now' | 'later'>('now');
  const [when, setWhen] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const minLocal = useMemo(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000 + 120_000).toISOString().slice(0, 16), [open]);

  async function go() {
    setError('');
    let iso: string | null = null;
    if (mode === 'later') {
      const t = new Date(when);
      if (!when || Number.isNaN(t.getTime()) || t.getTime() < Date.now() + 60_000) return setError('Pick a date and time at least a minute from now.');
      iso = t.toISOString();
    }
    setBusy(true);
    const ok = await onPublish(iso, note.trim());
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <dialog ref={ref} aria-labelledby="pub-title" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} className="m-auto w-[min(92vw,28rem)] rounded-2xl p-0 shadow-2xl backdrop:bg-black/40">
      <div className="p-6">
        <h2 id="pub-title" className="text-lg font-semibold">
          Publish homepage visuals
        </h2>
        <p className="mt-1 text-sm text-[var(--a-ink2)]">{dirty ? 'Your unsaved edits are saved as the draft first. ' : ''}Visitors see the new design the next time they load the homepage.</p>
        <div role="radiogroup" aria-label="When" className="mt-4 space-y-2 text-sm">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="radio" name="when" checked={mode === 'now'} onChange={() => setMode('now')} /> Publish now
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="radio" name="when" checked={mode === 'later'} onChange={() => setMode('later')} /> Schedule for later
          </label>
        </div>
        {mode === 'later' && (
          <div className="mt-3">
            <TextInput label="Go live at (your local time)" type="datetime-local" min={minLocal} value={when} onChange={(e) => setWhen(e.target.value)} error={error} hint="It switches over by itself at that moment. You can cancel it before then." />
          </div>
        )}
        <div className="mt-3">
          <TextInput label="Note (optional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Autumn campaign" />
        </div>
        {mode === 'now' && error && (
          <p role="alert" className="mt-2 text-sm text-[var(--a-bad)]">
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={go}>
            {mode === 'now' ? 'Publish now' : 'Schedule'}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

function ResetDialog({ open, canPublish, onClose, onReset }: { open: boolean; canPublish: boolean; onClose: () => void; onReset: (publish: boolean) => Promise<void> }) {
  const [alsoPublish, setAlsoPublish] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <ConfirmDialog
      open={open}
      title="Reset to the default design?"
      confirmLabel="Reset"
      danger
      busy={busy}
      onClose={onClose}
      onConfirm={async () => {
        setBusy(true);
        await onReset(alsoPublish && canPublish);
        setBusy(false);
        onClose();
      }}
    >
      <p>Your draft is replaced with the design the site shipped with. Earlier versions stay in the history, so you can load them back.</p>
      {canPublish && (
        <label className="mt-3 flex cursor-pointer items-start gap-2">
          <input type="checkbox" className="mt-1" checked={alsoPublish} onChange={(e) => setAlsoPublish(e.target.checked)} />
          <span>Also put it on the live homepage right now</span>
        </label>
      )}
    </ConfirmDialog>
  );
}
