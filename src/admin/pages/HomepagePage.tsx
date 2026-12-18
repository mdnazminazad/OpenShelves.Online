import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { ApiError, api, del, get, post, put, type Book, categoryLabel, type Category, type Paged } from '../api';
import { useAuth } from '../auth';
import { DEFAULT_PROMO, SECTIONS, SECTION_BY_ID, type FieldDef } from '../../homepage/registry';
import { SAFE_LINK, resolveContent } from '../../homepage/resolve';
import type { Announcement, Banner, FaqEntry, FeaturedConfig, FeaturedMode, HomepageContent, PromoCard, StoredHomepage, Testimonial, Tone } from '../../homepage/types';
import { imageUrl } from '../../visuals/heroConfig';
import { MOCK_PLANS } from '../../api/plans';
import type { PublicBook } from '../../library/types';
import { Link } from '../router';
import { Badge, Button, Card, ConfirmDialog, ErrorNotice, Field, Loading, PageHeader, SelectInput, TextArea, TextInput, cx, formatDateTime, useDebounced, useLoad, useToast } from '../ui';

interface VersionRow {
  id: string;
  state: 'published' | 'scheduled';
  publishAt: string | null;
  note: string | null;
  createdAt: string;
  by: string | null;
}
interface State {
  draft: StoredHomepage;
  hasDraft: boolean;
  draftSavedAt: string | null;
  live: { content: StoredHomepage; version: string; publishedAt: string | null };
  scheduled: VersionRow[];
  history: VersionRow[];
}

const TABS = [
  ['sections', 'Sections and text'],
  ['announcement', 'Announcement'],
  ['featured', 'Featured books'],
  ['testimonials', 'Testimonials'],
  ['faq', 'FAQ questions'],
  ['banners', 'Banners'],
  ['promos', 'Promo cards'],
  ['history', 'History'],
] as const;
type Tab = (typeof TABS)[number][0];

const newId = () => `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** the document sent to the API: every part spelled out */
const toStored = (c: HomepageContent): StoredHomepage => ({ schemaVersion: 1, announcement: c.announcement, sections: c.sections, order: c.order, featured: c.featured, testimonials: c.testimonials, faq: c.faq, banners: c.banners, promos: c.promos });

/** a plain-English list of what differs between two versions of the page, for the publish confirmation */
function describeChanges(next: HomepageContent, live: HomepageContent): string[] {
  const out: string[] = [];
  const j = JSON.stringify;
  if (j(next.announcement) !== j(live.announcement)) out.push('Announcement');
  for (const def of SECTIONS) {
    const a = next.sections[def.id]!;
    const b = live.sections[def.id]!;
    if (a.visible !== b.visible) out.push(`${def.label}: ${a.visible ? 'now shown' : 'now hidden'}`);
    const changed = def.fields.filter((f) => a.fields[f.key] !== b.fields[f.key]).length;
    if (changed) out.push(`${def.label}: ${changed} text${changed === 1 ? '' : 's'} changed`);
  }
  if (j(next.order) !== j(live.order)) out.push('Order of sections');
  if (j(next.featured) !== j(live.featured)) out.push('Featured books rule');
  if (j(next.testimonials) !== j(live.testimonials)) out.push('Testimonials');
  if (j(next.faq) !== j(live.faq)) out.push('FAQ questions');
  if (j(next.banners) !== j(live.banners)) out.push('Banners');
  if (j(next.promos) !== j(live.promos)) out.push('Promo cards');
  return out;
}

export function HomepagePage() {
  const { can } = useAuth();
  const toast = useToast();
  const server = useLoad(() => get<State>('/homepage'), []);
  const [content, setContent] = useState<HomepageContent | null>(null);
  const [savedJson, setSavedJson] = useState('');
  const [tab, setTab] = useState<Tab>('sections');
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [publishOpen, setPublishOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | { kind: 'reset' | 'discard' | 'revert'; id?: string }>(null);
  const [featuredBooks, setFeaturedBooks] = useState<PublicBook[]>([]);
  const canPublish = can('homepage:publish');

  useEffect(() => {
    document.title = 'Homepage · OpenShelves Admin';
  }, []);
  useEffect(() => {
    if (server.data) {
      const c = resolveContent(server.data.draft);
      setContent(c);
      setSavedJson(JSON.stringify(toStored(c)));
    }
  }, [server.data]);

  const dirty = content !== null && JSON.stringify(toStored(content)) !== savedJson;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const liveContent = useMemo(() => resolveContent(server.data?.live.content), [server.data]);
  const changes = useMemo(() => (content ? describeChanges(content, liveContent) : []), [content, liveContent]);

  // the featured rule, resolved the way the public page does it, for the preview and the editor
  const featuredJson = content ? JSON.stringify(content.featured) : '';
  const debouncedFeatured = useDebounced(featuredJson, 400);
  useEffect(() => {
    if (!debouncedFeatured) return;
    let live = true;
    post<{ items: PublicBook[] }>('/homepage/resolve-featured', { featured: JSON.parse(debouncedFeatured) })
      .then((r) => live && setFeaturedBooks(r.items))
      .catch(() => live && setFeaturedBooks([]));
    return () => {
      live = false;
    };
  }, [debouncedFeatured]);

  const update = (fn: (c: HomepageContent) => HomepageContent) => setContent((c) => (c ? fn(c) : c));

  const explain = (err: ApiError) =>
    Object.entries(err.fields).map(([path, msg]) => {
      const m = /sections\.([a-z]+)\.fields\.(\w+)/.exec(path);
      if (m) return `${SECTION_BY_ID[m[1]!]?.label ?? m[1]} → ${SECTION_BY_ID[m[1]!]?.fields.find((f) => f.key === m[2])?.label ?? m[2]}: ${msg}`;
      return `${path.replace(/\./g, ' → ')}: ${msg}`;
    });

  async function saveDraft(silent = false) {
    if (!content) return false;
    setSaving(true);
    setProblems([]);
    try {
      await put('/homepage/draft', { content: toStored(content) });
      setSavedJson(JSON.stringify(toStored(content)));
      if (!silent) toast('Draft saved. It is not live yet.');
      return true;
    } catch (err) {
      setProblems(err instanceof ApiError ? (Object.keys(err.fields).length ? explain(err) : [err.message]) : ['Could not save the draft.']);
      toast('Could not save. Check the problems listed.', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function publish(publishAt: string | null, note: string) {
    if (dirty && !(await saveDraft(true))) return false;
    try {
      const res = await post<{ scheduled: boolean; publishAt: string | null }>('/homepage/publish', { ...(publishAt ? { publishAt } : {}), ...(note ? { note } : {}) });
      toast(res.scheduled ? `Scheduled for ${formatDateTime(res.publishAt)}.` : 'Published. The homepage now shows these changes.');
      server.reload();
      return true;
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not publish.', 'error');
      return false;
    }
  }

  async function openFullPreview() {
    if (dirty && !(await saveDraft(true))) return;
    window.open('/?homepagePreview=draft', '_blank', 'noopener');
  }

  async function runConfirmed() {
    if (!confirm) return;
    try {
      if (confirm.kind === 'discard') {
        const r = await post<{ content: StoredHomepage }>('/homepage/discard');
        const c = resolveContent(r.content);
        setContent(c);
        setSavedJson(JSON.stringify(toStored(c)));
        toast('Draft discarded. The editor shows what is live.');
      } else if (confirm.kind === 'reset') {
        const r = await post<{ content: StoredHomepage }>('/homepage/reset', { publish: false });
        const c = resolveContent(r.content);
        setContent(c);
        setSavedJson(JSON.stringify(toStored(c)));
        toast('Draft reset to the default homepage. Publish to put it live.');
      } else if (confirm.kind === 'revert' && confirm.id) {
        const r = await post<{ content: StoredHomepage }>(`/homepage/revert/${confirm.id}`);
        const c = resolveContent(r.content);
        setContent(c);
        setSavedJson(JSON.stringify(toStored(c)));
        toast('Reverted. The live homepage now shows that earlier version.');
      }
      server.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'That did not work.', 'error');
    }
    setConfirm(null);
  }

  async function loadVersion(id: string) {
    try {
      const r = await post<{ content: StoredHomepage }>(`/homepage/restore/${id}`);
      const c = resolveContent(r.content);
      setContent(c);
      setSavedJson(JSON.stringify(toStored(c)));
      setTab('sections');
      toast('Loaded into the draft. Publish it when you are ready.');
      server.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not load that version.', 'error');
    }
  }

  if (server.error) return <ErrorNotice error={server.error} onRetry={server.reload} />;
  if (!content || !server.data) return <Loading />;
  const state = server.data;

  return (
    <>
      <PageHeader
        title="Homepage"
        description="Edit what the homepage says, which sections show and in what order. Changes appear in the preview straight away; nothing is public until you publish."
        actions={
          <>
            <Button variant="secondary" onClick={openFullPreview}>
              Preview full page
            </Button>
            <Button variant="secondary" onClick={() => saveDraft()} loading={saving} disabled={!dirty}>
              Save draft
            </Button>
            {canPublish ? <Button onClick={() => setPublishOpen(true)} disabled={saving || (!dirty && changes.length === 0)}>Publish…</Button> : <span className="text-xs text-[var(--a-ink2)]">Only a Super Admin can publish.</span>}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="green">Live: {state.live.version === 'default' ? 'default homepage' : `published ${formatDateTime(state.live.publishedAt)}`}</Badge>
        {dirty ? <Badge tone="amber">Unsaved edits</Badge> : changes.length > 0 ? <Badge tone="amber">Draft differs from live ({changes.length})</Badge> : <Badge tone="neutral">Draft matches live</Badge>}
        {state.scheduled.length > 0 && <Badge tone="blue">{state.scheduled.length} scheduled</Badge>}
        <span className="flex-1" />
        <Link to="/admin/visuals" className="text-[var(--a-jade-ink)] underline">
          Floating covers: Homepage visuals
        </Link>
        <Button variant="ghost" className="px-3 py-1.5" disabled={!dirty && !state.hasDraft} onClick={() => setConfirm({ kind: 'discard' })}>
          Discard draft
        </Button>
        <Button variant="ghost" className="px-3 py-1.5" onClick={() => setConfirm({ kind: 'reset' })}>
          Reset to default
        </Button>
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

      <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_28rem]">
        <div className="min-w-0 space-y-4">
          <div role="tablist" aria-label="Homepage settings" className="flex flex-wrap gap-1.5">
            {TABS.map(([id, label]) => (
              <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)} className={cx('cursor-pointer rounded-full px-4 py-2 text-sm font-medium', tab === id ? 'adm-solid text-white' : 'bg-white text-[var(--a-ink)] hover:bg-[var(--a-sunk)]')}>
                {label}
              </button>
            ))}
          </div>

          {tab === 'sections' && <SectionsPanel content={content} update={update} />}
          {tab === 'announcement' && <AnnouncementPanel value={content.announcement} onChange={(announcement) => update((c) => ({ ...c, announcement }))} />}
          {tab === 'featured' && <FeaturedPanel value={content.featured} resolved={featuredBooks} onChange={(featured) => update((c) => ({ ...c, featured }))} />}
          {tab === 'testimonials' && <TestimonialsPanel list={content.testimonials} onChange={(testimonials) => update((c) => ({ ...c, testimonials }))} />}
          {tab === 'faq' && <FaqPanel list={content.faq} onChange={(faq) => update((c) => ({ ...c, faq }))} />}
          {tab === 'banners' && (
            <BannersPanel
              list={content.banners}
              onChange={(banners) =>
                update((c) => {
                  // a new banner joins the page order above the finale; a removed one leaves it
                  const ids = new Set(banners.map((b) => `banner:${b.id}`));
                  const order = c.order.filter((id) => !id.startsWith('banner:') || ids.has(id));
                  for (const b of banners) if (!order.includes(`banner:${b.id}`)) order.splice(Math.max(0, order.indexOf('sendoff')), 0, `banner:${b.id}`);
                  return { ...c, banners, order };
                })
              }
            />
          )}
          {tab === 'promos' && <PromosPanel list={content.promos} onChange={(promos) => update((c) => ({ ...c, promos }))} />}
          {tab === 'history' && <HistoryPanel state={state} canPublish={canPublish} onLoad={loadVersion} onRevert={(id) => setConfirm({ kind: 'revert', id })} onCancel={async (id) => {
            try {
              await del(`/homepage/scheduled/${id}`);
              toast('Scheduled change cancelled.');
            } catch (err) {
              toast(err instanceof ApiError ? err.message : 'Could not cancel.', 'error');
            }
            server.reload();
          }} />}
        </div>

        <PreviewPane content={content} featuredBooks={featuredBooks} />
      </div>

      <PublishDialog open={publishOpen} changes={changes} dirty={dirty} onClose={() => setPublishOpen(false)} onPublish={publish} />
      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'revert' ? 'Revert the live homepage?' : confirm?.kind === 'reset' ? 'Reset to the default homepage?' : 'Discard your draft?'}
        confirmLabel={confirm?.kind === 'revert' ? 'Revert now' : confirm?.kind === 'reset' ? 'Reset draft' : 'Discard draft'}
        danger
        onConfirm={runConfirmed}
        onClose={() => setConfirm(null)}
      >
        {confirm?.kind === 'revert' && <p>The live homepage switches to that earlier version immediately. The version you replace stays in the history, so you can switch back.</p>}
        {confirm?.kind === 'reset' && <p>Your draft is replaced with the text and layout the site shipped with. The live homepage doesn't change until you publish. Earlier versions stay in the history.</p>}
        {confirm?.kind === 'discard' && <p>Your unpublished edits are thrown away and the editor goes back to what is live now.</p>}
      </ConfirmDialog>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Sections: order, visibility and text                               */

function FieldEditor({ def, value, onChange }: { def: FieldDef; value: string; onChange: (v: string) => void }) {
  const bad = def.kind === 'url' && value.trim() !== '' && !SAFE_LINK.test(value.trim());
  const common = { label: def.label, value, error: bad ? 'Use a full http(s) link, a path like /library, a #section or a mailto: link.' : undefined, hint: def.hint };
  return def.kind === 'textarea' ? <TextArea {...common} maxLength={1200} className="sm:col-span-2" onChange={(e) => onChange(e.target.value)} /> : <TextInput {...common} maxLength={def.kind === 'url' ? 500 : 300} onChange={(e) => onChange(e.target.value)} placeholder={def.kind === 'url' ? 'https://… or /page or #section' : undefined} />;
}

function SectionsPanel({ content, update }: { content: HomepageContent; update: (fn: (c: HomepageContent) => HomepageContent) => void }) {
  const [open, setOpen] = useState<string | null>('hero');
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [announce, setAnnounce] = useState('');

  const label = (id: string) => (id.startsWith('banner:') ? `Banner: ${content.banners.find((b) => `banner:${b.id}` === id)?.title || 'untitled'}` : (SECTION_BY_ID[id]?.label ?? id));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= content.order.length || from === to) return;
    update((c) => {
      const order = [...c.order];
      const [id] = order.splice(from, 1);
      order.splice(to, 0, id!);
      setAnnounce(`${label(id!)} moved to position ${to + 1} of ${order.length}`);
      return { ...c, order };
    });
  };
  const setVisible = (id: string, visible: boolean) => update((c) => ({ ...c, sections: { ...c.sections, [id]: { ...c.sections[id]!, visible } } }));
  const setField = (id: string, key: string, value: string) => update((c) => ({ ...c, sections: { ...c.sections, [id]: { ...c.sections[id]!, fields: { ...c.sections[id]!.fields, [key]: value } } } }));

  const textEditor = (id: string) => {
    const def = SECTION_BY_ID[id];
    if (!def) return null;
    return (
      <div className="mt-3 border-t border-[var(--a-line)] pt-4">
        <p className="mb-3 text-xs text-[var(--a-ink2)]">{def.description}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {def.fields.map((f) => (
            <FieldEditor key={f.key} def={f} value={content.sections[id]!.fields[f.key] ?? f.default} onChange={(v) => setField(id, f.key, v)} />
          ))}
        </div>
        <Button variant="ghost" className="mt-3 px-3 py-1.5 text-xs" onClick={() => def.fields.forEach((f) => setField(id, f.key, f.default))}>
          Restore this section's default text
        </Button>
      </div>
    );
  };

  const row = (id: string, index: number | null) => {
    const movable = index !== null;
    const isBanner = id.startsWith('banner:');
    const visible = isBanner ? (content.banners.find((b) => `banner:${b.id}` === id)?.enabled ?? false) : content.sections[id]?.visible !== false;
    return (
      <li
        key={id}
        draggable={movable}
        onDragStart={(e) => {
          if (!movable) return;
          setDragging(index);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', id);
        }}
        onDragOver={(e) => {
          if (!movable) return;
          e.preventDefault();
          if (over !== index) setOver(index);
        }}
        onDragEnd={() => {
          setDragging(null);
          setOver(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (dragging !== null && movable) move(dragging, index);
          setDragging(null);
          setOver(null);
        }}
        className={cx('rounded-2xl bg-white p-3 adm-clay-sm', dragging === index && dragging !== null && 'opacity-40', over === index && dragging !== null && dragging !== index && 'ring-2 ring-[var(--a-jade-ink)]')}
      >
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className={cx('select-none px-1 text-xl', movable ? 'cursor-grab text-[var(--a-ink2)]' : 'text-[var(--a-ink2)]')} title={movable ? 'Drag to reorder' : 'Fixed position'}>
            ⋮⋮
          </span>
          <button type="button" onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id} className={cx('min-w-0 flex-1 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-[var(--a-jade-ink)]', !visible && 'opacity-50')}>
            <span className="block truncate font-medium">{label(id)}</span>
            <span className="block truncate text-xs text-[var(--a-ink2)]">{isBanner ? 'Edit under Banners' : (SECTION_BY_ID[id]?.description ?? '')}</span>
          </button>
          {movable && (
            <span className="flex flex-none items-center gap-1">
              <Button variant="ghost" className="px-2.5 py-1" disabled={index === 0} onClick={() => move(index, index - 1)} aria-label={`Move ${label(id)} up`}>
                ↑
              </Button>
              <Button variant="ghost" className="px-2.5 py-1" disabled={index === content.order.length - 1} onClick={() => move(index, index + 1)} aria-label={`Move ${label(id)} down`}>
                ↓
              </Button>
            </span>
          )}
          {!isBanner && movable && (
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input type="checkbox" role="switch" className="h-4 w-4" checked={visible} onChange={(e) => setVisible(id, e.target.checked)} aria-label={`Show ${label(id)} on the homepage`} />
              {visible ? 'Shown' : 'Hidden'}
            </label>
          )}
          {!movable && <span className="text-xs text-[var(--a-ink2)]">{id === 'hero' ? 'Always first' : 'Always last'}</span>}
        </div>
        {open === id && !isBanner && textEditor(id)}
      </li>
    );
  };

  return (
    <div>
      <p className="sr-only" role="status" aria-live="assertive">
        {announce}
      </p>
      <p className="mb-3 text-sm text-[var(--a-ink2)]">Drag sections (or use the arrows) to reorder them, switch them off to hide them, and click a name to edit its text. The hero stays first and the footer last.</p>
      <ol className="space-y-2" aria-label="Homepage sections, in order">
        {row('hero', null)}
        {content.order.map((id, i) => row(id, i))}
        {row('footer', null)}
      </ol>
      <p className="mt-3 text-xs text-[var(--a-ink2)]">The covers that fly from one section to the next follow the page in its usual order; if you move the sections they pass through, they simply skip the ones that are out of order.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */

const TONE_OPTIONS = (
  <>
    <option value="dark">Dark</option>
    <option value="light">Light</option>
    <option value="accent">Coral</option>
  </>
);

function UrlInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const bad = value.trim() !== '' && !SAFE_LINK.test(value.trim());
  return <TextInput label={label} value={value} onChange={(e) => onChange(e.target.value)} maxLength={500} placeholder="https://… or /page or #section" error={bad ? 'Use a full http(s) link, a path like /library, a #section or a mailto: link.' : undefined} />;
}

function AnnouncementPanel({ value, onChange }: { value: Announcement; onChange: (a: Announcement) => void }) {
  return (
    <Card aria-labelledby="ann-h">
      <h2 id="ann-h" className="mb-1 text-base font-semibold">
        Announcement
      </h2>
      <p className="mb-4 text-xs text-[var(--a-ink2)]">A short message that floats under the navigation at the top of the page, until a visitor dismisses it or scrolls on.</p>
      <label className="mb-4 flex cursor-pointer items-center gap-2 text-sm font-medium">
        <input type="checkbox" role="switch" className="h-4 w-4" checked={value.enabled} onChange={(e) => onChange({ ...value, enabled: e.target.checked })} />
        Show the announcement
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput className="sm:col-span-2" label="Message" value={value.text} maxLength={200} onChange={(e) => onChange({ ...value, text: e.target.value })} hint={`${value.text.length}/200`} />
        <TextInput label="Link text (optional)" value={value.linkLabel} maxLength={60} onChange={(e) => onChange({ ...value, linkLabel: e.target.value })} />
        <UrlInput label="Link address" value={value.linkUrl} onChange={(linkUrl) => onChange({ ...value, linkUrl })} />
        <SelectInput label="Colour" value={value.tone} onChange={(e) => onChange({ ...value, tone: e.target.value as Tone })}>
          {TONE_OPTIONS}
        </SelectInput>
        <label className="flex cursor-pointer items-center gap-2 self-end pb-3 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={value.dismissible} onChange={(e) => onChange({ ...value, dismissible: e.target.checked })} />
          Visitors can dismiss it
        </label>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */

const MODES: Array<[FeaturedMode, string, string]> = [
  ['featured', 'The library’s Featured books', 'Books marked Featured, in the order set under Featured order.'],
  ['newest', 'Newest books', 'The most recently added books.'],
  ['most_viewed', 'Most viewed', 'The books visitors open most.'],
  ['top_rated', 'Highest rated', 'Books with the best ratings (unrated books come last).'],
  ['category', 'From one category', 'The newest books in a category you pick.'],
  ['manual', 'Choose by hand', 'Pick exactly which books, in the order you want.'],
];

function FeaturedPanel({ value, resolved, onChange }: { value: FeaturedConfig; resolved: PublicBook[]; onChange: (f: FeaturedConfig) => void }) {
  const categories = useLoad(() => get<{ items: Category[] }>('/categories'), []);
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 300);
  const found = useLoad(() => (value.mode === 'manual' && dq ? get<Paged<Book>>('/books', { q: dq, pageSize: 8, status: 'published' }) : Promise.resolve(null)), [dq, value.mode]);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const manual = value.mode === 'manual';
  const resolvedIds = new Set(resolved.map((b) => b.id));

  // names for the books already chosen
  useEffect(() => {
    const missing = value.ids.filter((id) => !titles[id]);
    if (!missing.length) return;
    Promise.all(missing.map((id) => get<Book>(`/books/${id}`).then((b) => [id, b.title] as const).catch(() => [id, 'Removed book'] as const))).then((pairs) => setTitles((t) => ({ ...t, ...Object.fromEntries(pairs) })));
  }, [value.ids.join(',')]);

  const move = (i: number, to: number) => {
    if (to < 0 || to >= value.ids.length) return;
    const ids = [...value.ids];
    const [x] = ids.splice(i, 1);
    ids.splice(to, 0, x!);
    onChange({ ...value, ids });
  };

  return (
    <Card aria-labelledby="feat-h">
      <h2 id="feat-h" className="mb-1 text-base font-semibold">
        Featured books
      </h2>
      <p className="mb-4 text-xs text-[var(--a-ink2)]">The “Featured books” section of the homepage. Only published (or coming soon) books ever appear, whatever you choose here. Edit its title and button under Sections and text.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectInput label="Which books" value={value.mode} onChange={(e) => onChange({ ...value, mode: e.target.value as FeaturedMode })} hint={MODES.find((m) => m[0] === value.mode)?.[2]}>
          {MODES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </SelectInput>
        <TextInput label="How many (1–12)" type="number" min={1} max={12} value={value.limit} onChange={(e) => onChange({ ...value, limit: Math.min(12, Math.max(1, Number(e.target.value) || 1)) })} />
        {value.mode === 'category' && (
          <SelectInput label="Category" value={value.categorySlug ?? ''} onChange={(e) => onChange({ ...value, categorySlug: e.target.value || null })} error={value.categorySlug ? undefined : 'Choose a category.'}>
            <option value="">Choose…</option>
            {categories.data?.items.map((c) => (
              <option key={c.id} value={c.slug}>
                {categoryLabel(c, categories.data!.items)}
              </option>
            ))}
          </SelectInput>
        )}
      </div>

      {manual && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div>
            <TextInput label="Find a book to add" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, author or ISBN" />
            <ul className="mt-2 space-y-1.5" aria-label="Search results">
              {found.data?.items.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--a-line)] px-3 py-2 text-sm">
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{b.title}</span> <span className="text-[var(--a-ink2)]">{b.authors.map((a) => a.name).join(', ')}</span>
                  </span>
                  <Button variant="secondary" className="px-3 py-1" disabled={value.ids.includes(b.id) || value.ids.length >= 12} onClick={() => (setTitles((t) => ({ ...t, [b.id]: b.title })), onChange({ ...value, ids: [...value.ids, b.id] }))}>
                    {value.ids.includes(b.id) ? 'Added' : 'Add'}
                  </Button>
                </li>
              ))}
              {dq && found.data && found.data.items.length === 0 && <li className="text-sm text-[var(--a-ink2)]">No published books match.</li>}
            </ul>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium">Chosen, in order</p>
            {value.ids.length === 0 && <p className="text-sm text-[var(--a-ink2)]">None yet. Search on the left.</p>}
            <ol className="space-y-1.5" aria-label="Chosen books">
              {value.ids.map((id, i) => (
                <li key={id} className="flex items-center gap-2 rounded-xl border border-[var(--a-line)] px-3 py-2 text-sm">
                  <span className="w-5 text-center text-xs tabular-nums text-[var(--a-ink2)]">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {titles[id] ?? '…'} {!resolvedIds.has(id) && resolved.length > 0 && <Badge tone="amber">Not public: hidden</Badge>}
                  </span>
                  <Button variant="ghost" className="px-2 py-1" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${titles[id] ?? 'book'} up`}>
                    ↑
                  </Button>
                  <Button variant="ghost" className="px-2 py-1" disabled={i === value.ids.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${titles[id] ?? 'book'} down`}>
                    ↓
                  </Button>
                  <Button variant="ghost" className="px-2 py-1 text-[var(--a-bad)]" onClick={() => onChange({ ...value, ids: value.ids.filter((x) => x !== id) })} aria-label={`Remove ${titles[id] ?? 'book'}`}>
                    Remove
                  </Button>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}

      <div className="mt-6">
        <p className="mb-2 text-sm font-medium">What visitors will see ({resolved.length})</p>
        {resolved.length === 0 ? (
          <p className="rounded-xl bg-[var(--a-sunk-soft)] px-4 py-3 text-sm text-[var(--a-ink2)]">No books match, so the section is left out of the homepage.</p>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {resolved.map((b) => (
              <li key={b.id} className="w-20 text-center text-xs">
                {b.thumbUrl ? <img src={imageUrl(b.thumbUrl)} alt="" className="mb-1 h-28 w-20 rounded-lg object-cover" /> : <div className="mb-1 h-28 w-20 rounded-lg bg-[var(--a-sunk)]" />}
                <span className="line-clamp-2">{b.title}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Lists: testimonials, FAQ, banners, promo cards                      */

function ListEditor<T extends { id: string; enabled: boolean }>({ title, intro, list, onChange, make, label, children, max }: { title: string; intro: string; list: T[]; onChange: (l: T[]) => void; make: () => T; label: (item: T, i: number) => string; children: (item: T, set: (patch: Partial<T>) => void) => ReactNode; max: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= list.length || from === to) return;
    const next = [...list];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x!);
    onChange(next);
  };
  const set = (id: string, patch: Partial<T>) => onChange(list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  return (
    <Card aria-label={title}>
      <h2 className="mb-1 text-base font-semibold">{title}</h2>
      <p className="mb-4 text-xs text-[var(--a-ink2)]">{intro}</p>
      {list.length === 0 && <p className="mb-3 rounded-xl bg-[var(--a-sunk-soft)] px-4 py-3 text-sm text-[var(--a-ink2)]">Nothing here yet.</p>}
      <ol className="space-y-2" aria-label={title}>
        {list.map((item, i) => (
          <li
            key={item.id}
            draggable
            onDragStart={(e) => {
              setDragging(i);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', item.id);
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
            className={cx('rounded-xl border border-[var(--a-line)] p-2.5', dragging === i && 'opacity-40', over === i && dragging !== null && dragging !== i && 'ring-2 ring-[var(--a-jade-ink)]')}
          >
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="cursor-grab select-none px-1 text-[var(--a-ink2)]">
                ⋮⋮
              </span>
              <button type="button" onClick={() => setOpen(open === item.id ? null : item.id)} aria-expanded={open === item.id} className={cx('min-w-0 flex-1 cursor-pointer truncate text-left text-sm font-medium', !item.enabled && 'opacity-50')}>
                {label(item, i) || '(empty)'}
              </button>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                <input type="checkbox" role="switch" className="h-4 w-4" checked={item.enabled} onChange={(e) => set(item.id, { enabled: e.target.checked } as Partial<T>)} aria-label={`Show ${label(item, i) || 'item'}`} />
                {item.enabled ? 'On' : 'Off'}
              </label>
              <Button variant="ghost" className="px-2 py-1" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label="Move up">
                ↑
              </Button>
              <Button variant="ghost" className="px-2 py-1" disabled={i === list.length - 1} onClick={() => move(i, i + 1)} aria-label="Move down">
                ↓
              </Button>
              <Button variant="ghost" className="px-2 py-1" disabled={list.length >= max} onClick={() => onChange([...list.slice(0, i + 1), { ...structuredClone(item), id: newId() }, ...list.slice(i + 1)])}>
                Copy
              </Button>
              <Button variant="ghost" className="px-2 py-1 text-[var(--a-bad)]" onClick={() => onChange(list.filter((x) => x.id !== item.id))} aria-label={`Delete ${label(item, i) || 'item'}`}>
                Delete
              </Button>
            </div>
            {open === item.id && <div className="mt-3 grid gap-4 border-t border-[var(--a-line)] pt-3 sm:grid-cols-2">{children(item, (patch) => set(item.id, patch))}</div>}
          </li>
        ))}
      </ol>
      <Button variant="secondary" className="mt-3" disabled={list.length >= max} onClick={() => {
        const x = make();
        onChange([...list, x]);
        setOpen(x.id);
      }}>
        Add
      </Button>
      <span className="ml-3 text-xs text-[var(--a-ink2)]">
        {list.length}/{max}
      </span>
    </Card>
  );
}

function ImagePicker({ value, onChange }: { value: string | null; onChange: (src: string | null) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api<{ src: string }>('POST', '/homepage/assets', { form: fd });
      onChange(res.src);
      toast('Image uploaded.');
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.file ?? err.message) : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Field label="Image (optional)" error={error} hint="PNG, JPEG, WebP, AVIF or a plain SVG, up to 5 MB.">
      {({ id }) => (
        <div className="flex items-center gap-3">
          {value && <img src={imageUrl(value)} alt="" className="h-16 w-24 rounded-lg object-cover" />}
          <input id={id} type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/svg+xml,.svg" onChange={upload} disabled={busy} className="block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-[var(--a-jade)] file:px-4 file:py-2 file:text-sm file:font-medium file:text-[#0e3a2e]" />
          {value && (
            <Button variant="ghost" className="px-2 py-1 text-[var(--a-bad)]" onClick={() => onChange(null)}>
              Remove
            </Button>
          )}
        </div>
      )}
    </Field>
  );
}

function TestimonialsPanel({ list, onChange }: { list: Testimonial[]; onChange: (l: Testimonial[]) => void }) {
  return (
    <ListEditor<Testimonial>
      title="Testimonials"
      intro="Reader quotes in the Reader community section. Each one is paired with a plan so its little box of books matches that plan."
      list={list}
      onChange={onChange}
      max={12}
      make={() => ({ id: newId(), enabled: true, quote: '', name: '', role: '', rating: 5, plan: MOCK_PLANS[0]?.name ?? '' })}
      label={(t) => (t.name ? `${t.name}: “${t.quote.slice(0, 50)}${t.quote.length > 50 ? '…' : ''}”` : t.quote.slice(0, 60))}
    >
      {(t, set) => (
        <>
          <TextInput label="Name" value={t.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
          <TextInput label="Role" value={t.role} maxLength={120} onChange={(e) => set({ role: e.target.value })} />
          <TextArea className="sm:col-span-2" label="Quote" value={t.quote} maxLength={500} onChange={(e) => set({ quote: e.target.value })} hint={`${t.quote.length}/500`} />
          <SelectInput label="Rating" value={String(t.rating)} onChange={(e) => set({ rating: Number(e.target.value) })}>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} star{n === 1 ? '' : 's'}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Plan" value={t.plan} onChange={(e) => set({ plan: e.target.value })}>
            {[...new Set([...MOCK_PLANS.map((p) => p.name), t.plan].filter(Boolean))].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </SelectInput>
        </>
      )}
    </ListEditor>
  );
}

function FaqPanel({ list, onChange }: { list: FaqEntry[]; onChange: (l: FaqEntry[]) => void }) {
  return (
    <ListEditor<FaqEntry>
      title="FAQ questions"
      intro="The questions and answers in the FAQ section, in the order they appear."
      list={list}
      onChange={onChange}
      max={40}
      make={() => ({ id: newId(), enabled: true, question: '', answer: '' })}
      label={(f) => f.question}
    >
      {(f, set) => (
        <>
          <TextInput className="sm:col-span-2" label="Question" value={f.question} maxLength={200} onChange={(e) => set({ question: e.target.value })} />
          <TextArea className="sm:col-span-2" label="Answer" value={f.answer} maxLength={1500} onChange={(e) => set({ answer: e.target.value })} hint={`${f.answer.length}/1500`} />
        </>
      )}
    </ListEditor>
  );
}

function BannersPanel({ list, onChange }: { list: Banner[]; onChange: (l: Banner[]) => void }) {
  return (
    <ListEditor<Banner>
      title="Banners"
      intro="Wide panels with a message and a button. A new banner appears just above the closing section; move it anywhere under Sections and text."
      list={list}
      onChange={onChange}
      max={10}
      make={() => ({ id: newId(), enabled: true, title: 'New banner', text: '', buttonLabel: 'Learn more', buttonUrl: '/library', tone: 'dark', imageSrc: null })}
      label={(b) => b.title}
    >
      {(b, set) => (
        <>
          <TextInput className="sm:col-span-2" label="Title" value={b.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} />
          <TextArea className="sm:col-span-2" label="Text" value={b.text} maxLength={400} onChange={(e) => set({ text: e.target.value })} />
          <TextInput label="Button text" value={b.buttonLabel} maxLength={60} onChange={(e) => set({ buttonLabel: e.target.value })} />
          <UrlInput label="Button link" value={b.buttonUrl} onChange={(buttonUrl) => set({ buttonUrl })} />
          <SelectInput label="Colour" value={b.tone} onChange={(e) => set({ tone: e.target.value as Tone })}>
            {TONE_OPTIONS}
          </SelectInput>
          <ImagePicker value={b.imageSrc} onChange={(imageSrc) => set({ imageSrc })} />
        </>
      )}
    </ListEditor>
  );
}

function PromosPanel({ list, onChange }: { list: PromoCard[]; onChange: (l: PromoCard[]) => void }) {
  return (
    <ListEditor<PromoCard>
      title="Promo cards"
      intro="Cards for offers, gifts or news, shown together in the Promotional cards section. With no cards, that section is left out. Edit its heading under Sections and text."
      list={list}
      onChange={onChange}
      max={8}
      make={() => ({ id: newId(), ...DEFAULT_PROMO })}
      label={(p) => p.title}
    >
      {(p, set) => (
        <>
          <TextInput className="sm:col-span-2" label="Title" value={p.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} />
          <TextArea className="sm:col-span-2" label="Text" value={p.text} maxLength={300} onChange={(e) => set({ text: e.target.value })} />
          <TextInput label="Emoji (shown when there is no image)" value={p.emoji ?? ''} maxLength={16} onChange={(e) => set({ emoji: e.target.value || null })} />
          <SelectInput label="Colour" value={p.tone} onChange={(e) => set({ tone: e.target.value as Tone })}>
            {TONE_OPTIONS}
          </SelectInput>
          <TextInput label="Button text" value={p.buttonLabel} maxLength={60} onChange={(e) => set({ buttonLabel: e.target.value })} />
          <UrlInput label="Button link" value={p.buttonUrl} onChange={(buttonUrl) => set({ buttonUrl })} />
          <ImagePicker value={p.imageSrc} onChange={(imageSrc) => set({ imageSrc })} />
        </>
      )}
    </ListEditor>
  );
}

/* ------------------------------------------------------------------ */

function HistoryPanel({ state, canPublish, onLoad, onRevert, onCancel }: { state: State; canPublish: boolean; onLoad: (id: string) => void; onRevert: (id: string) => void; onCancel: (id: string) => void }) {
  return (
    <Card aria-labelledby="hist-h">
      <h2 id="hist-h" className="mb-1 text-base font-semibold">
        Published versions
      </h2>
      <p className="mb-3 text-xs text-[var(--a-ink2)]">Every publish is kept. “Load into draft” lets you edit an old version; “Revert” puts it on the live homepage straight away (and is itself kept, so you can switch back).</p>
      {state.scheduled.length === 0 && state.history.length === 0 && <p className="rounded-xl bg-[var(--a-sunk-soft)] px-4 py-3 text-sm text-[var(--a-ink2)]">Nothing has been published yet: the homepage shows the default design.</p>}
      <ul className="divide-y divide-[var(--a-line)] text-sm">
        {state.scheduled.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <span>
              <Badge tone="blue">Scheduled</Badge> goes live {formatDateTime(v.publishAt)}
              {v.by && <span className="text-[var(--a-ink2)]"> · {v.by}</span>}
              {v.note && <span className="text-[var(--a-ink2)]"> · “{v.note}”</span>}
            </span>
            <span className="flex gap-1">
              <Button variant="ghost" className="px-3 py-1" onClick={() => onLoad(v.id)}>
                Load into draft
              </Button>
              {canPublish && (
                <Button variant="ghost" className="px-3 py-1 text-[var(--a-bad)]" onClick={() => onCancel(v.id)}>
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
            <span className="flex gap-1">
              <Button variant="ghost" className="px-3 py-1" onClick={() => onLoad(v.id)}>
                Load into draft
              </Button>
              {canPublish && v.id !== state.live.version && (
                <Button variant="ghost" className="px-3 py-1" onClick={() => onRevert(v.id)}>
                  Revert to this
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The real homepage in a frame; it receives the draft as you edit, so you see exactly what visitors will get */
const DEVICES = [
  { id: 'desktop', label: 'Desktop', w: 1280, h: 800 },
  { id: 'tablet', label: 'Tablet', w: 820, h: 900 },
  { id: 'mobile', label: 'Mobile', w: 390, h: 760 },
] as const;

function PreviewPane({ content, featuredBooks }: { content: HomepageContent; featuredBooks: PublicBook[] }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef({ content, featuredBooks });
  latest.current = { content, featuredBooks };
  const [device, setDevice] = useState<(typeof DEVICES)[number]['id']>('desktop');
  const [avail, setAvail] = useState(440);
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
  const send = () => frame.current?.contentWindow?.postMessage({ type: 'openshelves-homepage-preview', content: toStored(latest.current.content), featuredBooks: latest.current.featuredBooks }, window.location.origin);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.source === frame.current?.contentWindow && (e.data as { type?: string })?.type === 'openshelves-homepage-ready') send();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  const json = JSON.stringify([toStored(content), featuredBooks.map((b) => b.id)]);
  useEffect(() => {
    const t = window.setTimeout(send, 300);
    return () => window.clearTimeout(t);
  }, [json]);

  return (
    <Card aria-labelledby="pv-h" className="h-fit 2xl:sticky 2xl:top-20">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="pv-h" className="text-base font-semibold">
          Live preview
        </h2>
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Preview size" className="inline-flex rounded-full bg-[var(--a-sunk)] p-1 text-sm font-medium">
            {DEVICES.map((d) => (
              <button key={d.id} type="button" aria-pressed={device === d.id} onClick={() => setDevice(d.id)} className={cx('cursor-pointer rounded-full px-3 py-1', device === d.id ? 'bg-white shadow-sm' : 'text-[var(--a-ink2)]')}>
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
          <iframe key={key + device} ref={frame} src="/?homepagePreview=1" title={`Homepage preview, ${dev.label.toLowerCase()} size`} style={{ width: dev.w, height: dev.h, border: 0, transform: `scale(${scale})`, transformOrigin: 'top left' }} />
        </div>
      </div>
      <p className="mt-2 text-xs text-[var(--a-ink2)]">The real homepage at {dev.w}px wide, with your unpublished text, order and visuals. Scroll inside the frame. “Preview full page” opens it in its own tab.</p>
    </Card>
  );
}

function PublishDialog({ open, changes, dirty, onClose, onPublish }: { open: boolean; changes: string[]; dirty: boolean; onClose: () => void; onPublish: (publishAt: string | null, note: string) => Promise<boolean> }) {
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
    <dialog ref={ref} aria-labelledby="hp-title" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} className="m-auto w-[min(92vw,30rem)] rounded-2xl p-0 shadow-2xl backdrop:bg-black/40">
      <div className="p-6">
        <h2 id="hp-title" className="text-lg font-semibold">
          Publish homepage changes
        </h2>
        <p className="mt-1 text-sm text-[var(--a-ink2)]">{dirty ? 'Your unsaved edits are saved as the draft first. ' : ''}Visitors see the changes the next time they load the homepage. You can revert from the History tab at any time.</p>
        <div className="mt-4 rounded-xl bg-[var(--a-sunk-soft)] p-3 text-sm">
          <p className="mb-1 font-medium">What changes</p>
          {changes.length === 0 ? <p className="text-[var(--a-ink2)]">Nothing differs from the live homepage.</p> : (
            <ul className="list-disc space-y-0.5 pl-5">
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
        </div>
        <div role="radiogroup" aria-label="When" className="mt-4 space-y-2 text-sm">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="radio" name="hp-when" checked={mode === 'now'} onChange={() => setMode('now')} /> Publish now
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="radio" name="hp-when" checked={mode === 'later'} onChange={() => setMode('later')} /> Schedule for later
          </label>
        </div>
        {mode === 'later' && <div className="mt-3"><TextInput label="Go live at (your local time)" type="datetime-local" min={minLocal} value={when} onChange={(e) => setWhen(e.target.value)} error={error} hint="It switches over by itself at that moment. You can cancel it before then." /></div>}
        <div className="mt-3">
          <TextInput label="Note (optional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Winter campaign" />
        </div>
        {mode === 'now' && error && <p role="alert" className="mt-2 text-sm text-[var(--a-bad)]">{error}</p>}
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

