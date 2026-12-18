import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, assetUrl, categoryLabel, get, patch, post, type Category, type Confidence } from '../api';
import {
  CREDIT_ROLES,
  FIELD_LABEL,
  LICENSE_LABEL,
  UPLOAD_LABEL,
  fmtBytes,
  uploadBusy,
  type ComicAccess,
  type ComicDetail,
  type ComicStatus,
  type CreditRole,
  type LicenseType,
} from '../comicApi';
import { useAuth } from '../auth';
import { Link } from '../router';
import { Badge, Button, Card, ConfirmDialog, ErrorNotice, Loading, PageHeader, SelectInput, TextArea, TextInput, cx, formatDateTime, useToast } from '../ui';

interface Form {
  title: string;
  seriesName: string;
  issueNumber: string;
  volume: string;
  storyArc: string;
  publisher: string;
  publishedYear: string;
  publishedMonth: string;
  genre: string;
  categoryId: string;
  language: string;
  ageRating: string;
  synopsis: string;
  characters: string;
  tags: string;
  credits: Record<CreditRole, string>;
  status: ComicStatus;
  featured: boolean;
  readingDirection: 'ltr' | 'rtl';
  readingMode: 'single' | 'spread';
  access: ComicAccess;
  watermark: boolean;
  allowDownload: boolean;
  copyrightHolder: string;
  licenseType: LicenseType | '';
  licenseNotes: string;
  licenseExpires: string;
  rightsConfirmed: boolean;
  metaTitle: string;
  metaDescription: string;
}

const list = (s: string) => [...new Set(s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean))];
const num = (s: string) => (s.trim() === '' ? null : Number(s));

const toForm = (d: ComicDetail): Form => ({
  title: d.title,
  seriesName: d.seriesName ?? '',
  issueNumber: d.issueNumber ?? '',
  volume: d.volume ?? '',
  storyArc: d.storyArc ?? '',
  publisher: d.publisher ?? '',
  publishedYear: d.publishedYear?.toString() ?? '',
  publishedMonth: d.publishedMonth?.toString() ?? '',
  genre: d.genre ?? '',
  categoryId: d.categoryId ?? '',
  language: d.language,
  ageRating: d.ageRating ?? '',
  synopsis: d.synopsis ?? '',
  characters: d.characters.join(', '),
  tags: d.tags.join(', '),
  credits: Object.fromEntries(CREDIT_ROLES.map(([r]) => [r, d.credits[r].join(', ')])) as Record<CreditRole, string>,
  status: d.status,
  featured: d.featured,
  readingDirection: d.readingDirection,
  readingMode: d.readingMode,
  access: d.access,
  watermark: d.watermark,
  allowDownload: d.allowDownload,
  copyrightHolder: d.copyrightHolder ?? '',
  licenseType: d.licenseType ?? '',
  licenseNotes: d.licenseNotes ?? '',
  licenseExpires: d.licenseExpires ? d.licenseExpires.slice(0, 10) : '',
  rightsConfirmed: d.rightsConfirmed,
  metaTitle: d.metaTitle ?? '',
  metaDescription: d.metaDescription ?? '',
});

const toPayload = (f: Form, canPublish: boolean) => ({
  title: f.title,
  seriesName: f.seriesName.trim() || null,
  issueNumber: f.issueNumber.trim() || null,
  volume: f.volume.trim() || null,
  storyArc: f.storyArc.trim() || null,
  publisher: f.publisher.trim() || null,
  publishedYear: num(f.publishedYear),
  publishedMonth: num(f.publishedMonth),
  genre: f.genre.trim() || null,
  categoryId: f.categoryId || null,
  language: f.language.trim() || 'English',
  ageRating: f.ageRating.trim() || null,
  synopsis: f.synopsis.trim() || null,
  characters: list(f.characters),
  tags: list(f.tags),
  credits: Object.fromEntries(CREDIT_ROLES.map(([r]) => [r, list(f.credits[r])])),
  featured: f.featured,
  readingDirection: f.readingDirection,
  readingMode: f.readingMode,
  metaTitle: f.metaTitle.trim() || null,
  metaDescription: f.metaDescription.trim() || null,
  // status, access and rights are publishing decisions: only people who may publish send them
  ...(canPublish
    ? {
        status: f.status,
        access: f.access,
        watermark: f.watermark,
        allowDownload: f.allowDownload,
        copyrightHolder: f.copyrightHolder.trim() || null,
        licenseType: f.licenseType || null,
        licenseNotes: f.licenseNotes.trim() || null,
        licenseExpires: f.licenseExpires || null,
        rightsConfirmed: f.rightsConfirmed,
      }
    : {}),
});

const CONF_LABEL: Record<Confidence, string> = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };
const CONF_TONE: Record<Confidence, 'green' | 'amber' | 'red'> = { high: 'green', medium: 'amber', low: 'red' };

/** What the file told us about one field, and how sure we are; or a flag when it told us nothing */
function Flag({ d, k }: { d: ComicDetail; k: string }) {
  const m = d.fieldMeta[k];
  if (m)
    return (
      <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs">
        <Badge tone="blue">Auto-detected</Badge>
        <Badge tone={CONF_TONE[m.confidence]}>{CONF_LABEL[m.confidence]}</Badge>
        <span className="text-[var(--a-ink2)]">from {m.source}</span>
        {m.note && <span className="text-[var(--a-warn)]">{m.note}</span>}
      </p>
    );
  if (d.needsReview.includes(k))
    return (
      <p className="mb-1.5 text-xs">
        <Badge tone="amber">Needs review</Badge> <span className="text-[var(--a-ink2)]">Not found in the file. Fill it in if you know it, or leave it blank.</span>
      </p>
    );
  return null;
}

function Fld({ d, k, children, className }: { d: ComicDetail; k: string; children: ReactNode; className?: string }) {
  const flagged = d.needsReview.includes(k) || d.fieldMeta[k]?.confidence === 'low';
  return (
    <div className={cx(flagged && 'rounded-2xl bg-[var(--a-warn-bg)] p-3 ring-1 ring-[var(--a-warn-line)]', className)}>
      <Flag d={d} k={k} />
      {children}
    </div>
  );
}

function Check({ label, hint, checked, disabled, onChange }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={cx('flex items-start gap-3 text-sm', disabled && 'opacity-60')}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--a-jade-ink)]" />
      <span>
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-xs text-[var(--a-ink2)]">{hint}</span>}
      </span>
    </label>
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The review and edit form for one comic: every pre-filled field with its confidence, rights and access, pages, cover and statistics */
export function ComicFormPage({ id }: { id: string }) {
  const { can } = useAuth();
  const toast = useToast();
  const canEdit = can('comics:update');
  const canPublish = can('comics:publish');
  const [detail, setDetail] = useState<ComicDetail | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  useEffect(() => {
    get<{ items: Category[] }>('/categories')
      .then((r) => setCategories(r.items))
      .catch(() => undefined);
  }, []);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [confirm, setConfirm] = useState<'publish' | 'rebuild' | null>(null);
  const dirty = useRef(false);

  const load = async () => {
    try {
      const d = await get<ComicDetail>(`/comics/${id}`);
      setDetail(d);
      if (!dirty.current) setForm(toForm(d));
      setError(null);
      return d;
    } catch (err) {
      setError(err);
      return null;
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    if (detail) document.title = `${detail.title} · Comics · OpenShelves Admin`;
  }, [detail]);

  // while the file is still being read, check again every few seconds and fill the form in once it is done
  const busy = detail?.source ? uploadBusy(detail.source.status) : false;
  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(() => void load(), 2500);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    dirty.current = true;
    setForm((f) => (f ? { ...f, [k]: v } : f));
  };

  async function save(extra: Partial<Form> = {}, done = 'Saved.') {
    if (!form || !detail) return;
    setSaving(true);
    setFieldErrors({});
    try {
      const merged = { ...form, ...extra };
      const d = await patch<ComicDetail>(`/comics/${id}`, { ...toPayload(merged, canPublish), reviewed: reviewed || undefined });
      dirty.current = false;
      setDetail(d);
      setForm(toForm(d));
      setReviewed(false);
      toast(done);
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fields ?? {});
        toast(err.message, 'error');
      } else toast('Could not save.', 'error');
    } finally {
      setSaving(false);
      setConfirm(null);
    }
  }

  async function reprocess(mode: 'metadata' | 'full') {
    try {
      await post(`/comics/${id}/reprocess`, { mode });
      toast(mode === 'full' ? 'Rebuilding the pages and reading the file again.' : 'Reading the file again. Your edits are kept.');
      setConfirm(null);
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not start that.', 'error');
    }
  }

  async function uploadCover(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const d = await api<ComicDetail>('POST', `/comics/${id}/cover`, { form: fd });
      setDetail(d);
      toast('Cover replaced.');
    } catch (err) {
      toast(err instanceof ApiError ? (err.fields?.file ?? err.message) : 'Could not replace the cover.', 'error');
    }
  }

  const flagged = useMemo(() => (detail ? detail.needsReview.filter((k) => k in FIELD_LABEL) : []), [detail]);

  if (error && !detail) return <ErrorNotice error={error} onRetry={load} />;
  if (!detail || !form) return <Loading />;
  const d = detail;
  const f = form;
  const locked = !canEdit || Boolean(d.deletedAt);
  const err = (k: string) => fieldErrors[k];

  return (
    <>
      <PageHeader
        title={d.title}
        description={d.deletedAt ? 'This comic is in the trash. Restore it from the comics list to edit it.' : d.status === 'draft' ? 'Review what was read from the file, fix anything that is wrong, then save or publish.' : undefined}
        actions={
          <>
            <Badge tone={d.status === 'published' ? 'green' : d.status === 'archived' ? 'amber' : 'neutral'}>{d.status[0]!.toUpperCase() + d.status.slice(1)}</Badge>
            <a href={`/comics/${d.slug}/read`} target="_blank" rel="noreferrer" className="rounded-full border border-[var(--a-line)] bg-white px-4 py-2 text-sm font-medium hover:bg-[var(--a-sunk-soft)]">
              Preview in the reader
            </a>
            {d.status === 'published' && d.access !== 'private' && (
              <a href={`/comics/${d.slug}`} target="_blank" rel="noreferrer" className="rounded-full border border-[var(--a-line)] bg-white px-4 py-2 text-sm font-medium hover:bg-[var(--a-sunk-soft)]">
                View public page
              </a>
            )}
            <Link to="/admin/comics" className="text-sm text-[var(--a-jade-ink)] underline">
              All comics
            </Link>
          </>
        }
      />

      {/* where it came from, and how reading it went */}
      {d.source && (
        <Card className="mb-5" aria-label="Source file">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">Source file</h2>
            <Badge tone={d.source.status === 'ready' ? 'green' : d.source.status === 'failed' ? 'red' : 'blue'}>{UPLOAD_LABEL[d.source.status]}</Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--a-ink)]">
            <span className="font-medium">{d.source.originalName}</span> · {d.source.format.toUpperCase()} · {fmtBytes(d.source.bytes)} · uploaded {formatDateTime(d.source.createdAt)}
          </p>
          {busy && (
            <p role="status" className="mt-2 text-sm text-[var(--a-info)]">
              {UPLOAD_LABEL[d.source.status]}
              {d.source.status === 'building_pages' && d.source.pageCount ? ` · page ${d.source.pagesDone} of ${d.source.pageCount}` : ''}… This form fills in when it is done.
            </p>
          )}
          {d.source.status === 'failed' && (
            <p role="alert" className="mt-2 text-sm text-[var(--a-bad)]">
              {d.source.error}
            </p>
          )}
          {d.extraction?.sources && d.extraction.sources.length > 0 && <p className="mt-2 text-xs text-[var(--a-ink2)]">Read from: {d.extraction.sources.join(', ')}.</p>}
          {d.extraction?.cover && <p className="mt-1 text-xs text-[var(--a-ink2)]">Cover: {d.extraction.cover.reason}</p>}
          {d.extraction?.warnings?.map((w) => (
            <p key={w} role="note" className="mt-2 rounded-xl bg-[var(--a-warn-bg)] px-3 py-2 text-sm text-[var(--a-warn)]">
              {w}
            </p>
          ))}
          {canEdit && d.source.hasSource && !busy && !d.deletedAt && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="secondary" className="py-1.5" onClick={() => reprocess('metadata')}>
                Read the file again (keep my edits)
              </Button>
              <Button variant="ghost" className="py-1.5" onClick={() => setConfirm('rebuild')}>
                Rebuild all pages…
              </Button>
            </div>
          )}
        </Card>
      )}

      {flagged.length > 0 && !d.deletedAt && (
        <div role="note" className="mb-5 rounded-2xl bg-[var(--a-warn-bg)] px-4 py-3 text-sm text-[var(--a-warn)]">
          <p className="font-medium">{flagged.length} {flagged.length === 1 ? 'field needs' : 'fields need'} your eyes before this is published:</p>
          <p className="mt-1">{flagged.map((k) => FIELD_LABEL[k]).join(' · ')}</p>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[16rem_1fr]">
        {/* cover */}
        <div>
          <Card aria-label="Cover">
            <h2 className="text-base font-semibold">Cover</h2>
            <div className="mt-3">
              {d.coverUrl ? <img src={assetUrl(d.coverUrl)!} alt={`Cover of ${d.title}`} className="w-full rounded-xl object-cover shadow" /> : <div className="grid aspect-[2/3] place-items-center rounded-xl bg-[var(--a-sunk)] text-sm text-[var(--a-ink2)]">No cover yet</div>}
            </div>
            {d.needsReview.includes('cover') && (
              <p className="mt-2">
                <Badge tone="amber">Needs review</Badge>
              </p>
            )}
            {!locked && (
              <div className="mt-3">
                <input id="cover-file" type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" onChange={(e) => (e.target.files?.[0] && void uploadCover(e.target.files[0]), (e.target.value = ''))} />
                <label htmlFor="cover-file" className="inline-flex cursor-pointer items-center rounded-full border border-[var(--a-line)] bg-white px-4 py-2 text-sm font-medium hover:bg-[var(--a-sunk-soft)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--a-jade-ink)]">
                  Replace cover
                </label>
                <p className="mt-1.5 text-xs text-[var(--a-ink2)]">JPG, PNG, WebP or AVIF. Or use “Set as cover” on a page below.</p>
              </div>
            )}
          </Card>
          <Card className="mt-5" aria-label="Reading statistics">
            <h2 className="text-base font-semibold">Reading statistics</h2>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              {[
                ['Views', d.stats.views.toLocaleString()],
                ['Readers', d.stats.readers.toLocaleString()],
                ['Completion', `${Math.round(d.stats.completionRate * 100)}%`],
                ['Avg. pages read', `${d.stats.avgPagesRead} of ${d.stats.pageCount}`],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-[var(--a-ink2)]">{k}</dt>
                  <dd className="text-lg font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="space-y-5"
          noValidate
        >
          <fieldset disabled={locked} className="contents">
            <Card aria-label="Title and series">
              <h2 className="mb-3 text-base font-semibold">Title and series</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Fld d={d} k="title" className="sm:col-span-2">
                  <TextInput label="Title" required value={f.title} onChange={(e) => set('title', e.target.value)} error={err('title')} />
                </Fld>
                <Fld d={d} k="series">
                  <TextInput label="Series name" value={f.seriesName} onChange={(e) => set('seriesName', e.target.value)} hint="Comics with the same series name are grouped together on the site." />
                </Fld>
                <Fld d={d} k="issueNumber">
                  <TextInput label="Issue number" value={f.issueNumber} onChange={(e) => set('issueNumber', e.target.value)} hint="For example 5, 0 or Annual 2." />
                </Fld>
                <Fld d={d} k="volume">
                  <TextInput label="Volume" value={f.volume} onChange={(e) => set('volume', e.target.value)} />
                </Fld>
                <Fld d={d} k="storyArc">
                  <TextInput label="Story arc" value={f.storyArc} onChange={(e) => set('storyArc', e.target.value)} />
                </Fld>
              </div>
            </Card>

            <Card aria-label="Credits">
              <h2 className="mb-1 text-base font-semibold">Credits</h2>
              <p className="mb-3 text-sm text-[var(--a-ink2)]">Separate several names with commas. Nothing is guessed: a role stays empty when the file does not name anyone.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                {CREDIT_ROLES.map(([role, label]) => (
                  <Fld key={role} d={d} k={role}>
                    <TextInput label={label} value={f.credits[role]} onChange={(e) => set('credits', { ...f.credits, [role]: e.target.value })} />
                  </Fld>
                ))}
              </div>
            </Card>

            <Card aria-label="Publication">
              <h2 className="mb-3 text-base font-semibold">Publication</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Fld d={d} k="publisher" className="sm:col-span-2">
                  <TextInput label="Publisher" value={f.publisher} onChange={(e) => set('publisher', e.target.value)} />
                </Fld>
                <Fld d={d} k="publishedYear">
                  <TextInput label="Publication year" inputMode="numeric" value={f.publishedYear} onChange={(e) => set('publishedYear', e.target.value.replace(/\D/g, '').slice(0, 4))} error={err('publishedYear')} />
                </Fld>
                <Fld d={d} k="publishedMonth">
                  <SelectInput label="Publication month" value={f.publishedMonth} onChange={(e) => set('publishedMonth', e.target.value)}>
                    <option value="">Not set</option>
                    {MONTHS.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </SelectInput>
                </Fld>
                <Fld d={d} k="genre">
                  <TextInput label="Genre" value={f.genre} onChange={(e) => set('genre', e.target.value)} list="comic-genres" hint="One main genre. Add more as tags." />
                  <datalist id="comic-genres">
                    {['Action', 'Adventure', 'Comedy', 'Crime', 'Drama', 'Fantasy', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Slice of Life', 'Superhero', 'Thriller', 'Western'].map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </Fld>
                {categories.length > 0 && (
                  <SelectInput label="Category" value={f.categoryId} onChange={(e) => set('categoryId', e.target.value)} hint="The shelf this comic is filed on. Pick a sub-category to file it more precisely.">
                    <option value="">No category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {categoryLabel(c, categories)}
                      </option>
                    ))}
                  </SelectInput>
                )}
                <Fld d={d} k="tags">
                  <TextInput label="Tags" value={f.tags} onChange={(e) => set('tags', e.target.value)} hint="Comma separated." />
                </Fld>
                <Fld d={d} k="language">
                  <TextInput label="Language" value={f.language} onChange={(e) => set('language', e.target.value)} list="comic-languages" />
                  <datalist id="comic-languages">
                    {['English', 'Bengali', 'Spanish', 'French', 'German', 'Italian', 'Portuguese', 'Japanese', 'Korean', 'Chinese', 'Hindi', 'Arabic'].map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </Fld>
                <Fld d={d} k="ageRating">
                  <TextInput label="Age rating" value={f.ageRating} onChange={(e) => set('ageRating', e.target.value)} list="comic-ratings" />
                  <datalist id="comic-ratings">
                    {['Everyone', 'Teen', 'Mature 17+', 'Adults only 18+'].map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </Fld>
                <Fld d={d} k="pageCount">
                  <TextInput label="Page count" value={String(d.pageCount)} readOnly hint="Counted from the pages. Change it by adding, deleting or replacing pages below." />
                </Fld>
              </div>
            </Card>

            <Card aria-label="Synopsis">
              <h2 className="mb-3 text-base font-semibold">Synopsis</h2>
              <Fld d={d} k="synopsis">
                <TextArea label="Synopsis" rows={6} value={f.synopsis} onChange={(e) => set('synopsis', e.target.value)} hint="Shown on the comic's page and in search results. Write your own: nothing is made up for you." />
              </Fld>
              <Fld d={d} k="characters" className="mt-4">
                <TextInput label="Main characters" value={f.characters} onChange={(e) => set('characters', e.target.value)} hint="Comma separated. Only characters the file lists are filled in." />
              </Fld>
            </Card>

            <Card aria-label="Reading">
              <h2 className="mb-3 text-base font-semibold">Reading</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Fld d={d} k="readingDirection">
                  <SelectInput label="Reading direction" value={f.readingDirection} onChange={(e) => set('readingDirection', e.target.value as Form['readingDirection'])} hint="Right-to-left turns pages the manga way.">
                    <option value="ltr">Left to right</option>
                    <option value="rtl">Right to left (manga)</option>
                  </SelectInput>
                </Fld>
                <SelectInput label="Reading mode" value={f.readingMode} onChange={(e) => set('readingMode', e.target.value as Form['readingMode'])} hint="Two-page spread applies on wide screens; phones always show one page.">
                  <option value="single">Single page</option>
                  <option value="spread">Two-page spread</option>
                </SelectInput>
              </div>
            </Card>

            <Card aria-label="Access and rights">
              <h2 className="mb-1 text-base font-semibold">Access, copyright and licence</h2>
              <p className="mb-3 text-sm text-[var(--a-ink2)]">Record your permission to publish this comic. It cannot go live until a licence is chosen and you confirm the rights.{!canPublish && ' Only a librarian or Super Admin can change these.'}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectInput label="Who can read it" value={f.access} disabled={!canPublish} onChange={(e) => set('access', e.target.value as ComicAccess)} hint={f.access === 'public' ? 'Anyone with the link.' : f.access === 'registered' ? 'Only visitors with a free reader account.' : 'Only staff, in preview.'}>
                  <option value="public">Public</option>
                  <option value="registered">Registered users only</option>
                  <option value="private">Private</option>
                </SelectInput>
                <div className="space-y-3 pt-6">
                  <Check label="Stamp pages with the reader’s email" hint="A faint watermark on every page, added on the server." checked={f.watermark} disabled={!canPublish} onChange={(v) => set('watermark', v)} />
                  <Check label="Allow downloading the whole comic" hint="Off by default. Gives readers a CBZ of the reading-size pages." checked={f.allowDownload} disabled={!canPublish} onChange={(v) => set('allowDownload', v)} />
                </div>
                <TextInput label="Copyright holder" value={f.copyrightHolder} disabled={!canPublish} onChange={(e) => set('copyrightHolder', e.target.value)} hint="Shown as © on the comic's page." className="sm:col-span-2" />
                <Fld d={d} k="rights" className="sm:col-span-2">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <SelectInput label="Licence" value={f.licenseType} disabled={!canPublish} onChange={(e) => set('licenseType', e.target.value as Form['licenseType'])} error={err('licenseType')}>
                      <option value="">Choose…</option>
                      {(Object.keys(LICENSE_LABEL) as LicenseType[]).map((k) => (
                        <option key={k} value={k}>
                          {LICENSE_LABEL[k]}
                        </option>
                      ))}
                    </SelectInput>
                    <TextInput label="Licence expires" type="date" value={f.licenseExpires} disabled={!canPublish} onChange={(e) => set('licenseExpires', e.target.value)} hint="Leave empty if it does not expire." />
                    <TextArea label="Licence notes" rows={3} value={f.licenseNotes} disabled={!canPublish} onChange={(e) => set('licenseNotes', e.target.value)} hint="Who gave permission, when, and any conditions. Only staff see this." className="sm:col-span-2" />
                    <div className="sm:col-span-2">
                      <Check label="I confirm that I have the right to publish this comic on this site" checked={f.rightsConfirmed} disabled={!canPublish} onChange={(v) => set('rightsConfirmed', v)} />
                      {err('rightsConfirmed') && <p className="mt-1 text-xs font-medium text-[var(--a-bad)]">{err('rightsConfirmed')}</p>}
                    </div>
                  </div>
                </Fld>
              </div>
            </Card>

            <Card aria-label="Status and search">
              <h2 className="mb-3 text-base font-semibold">Status and search listing</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectInput label="Status" value={f.status} disabled={!canPublish} onChange={(e) => set('status', e.target.value as ComicStatus)} hint="Draft and Archived comics are invisible on the public site.">
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="archived">Archived</option>
                </SelectInput>
                <div className="pt-6">
                  <Check label="Featured on the comics page" checked={f.featured} onChange={(v) => set('featured', v)} />
                </div>
                <TextInput label="Page title for search engines" value={f.metaTitle} onChange={(e) => set('metaTitle', e.target.value)} maxLength={120} hint="Leave empty to use the title and writer." />
                <TextInput label="Description for search engines" value={f.metaDescription} onChange={(e) => set('metaDescription', e.target.value)} maxLength={320} hint="Leave empty to use the synopsis." />
              </div>
              {err('pages') && <p role="alert" className="mt-3 text-sm font-medium text-[var(--a-bad)]">{err('pages')}</p>}
            </Card>
          </fieldset>

          {!locked && (
            <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 rounded-2xl bg-white/95 p-3 shadow-[0_-4px_24px_rgba(0,0,0,0.08)] backdrop-blur">
              <Button type="submit" loading={saving}>
                {d.status === 'draft' && f.status === 'draft' ? 'Save as draft' : 'Save changes'}
              </Button>
              {canPublish && d.status !== 'published' && (
                <Button variant="secondary" disabled={saving} onClick={() => setConfirm('publish')}>
                  Publish…
                </Button>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} className="h-4 w-4 accent-[var(--a-jade-ink)]" />I have checked every field
              </label>
            </div>
          )}
        </form>
      </div>

      <PagesPanel detail={d} locked={locked} onChange={(nd) => (setDetail(nd), toast('Pages updated.'))} />

      <ConfirmDialog
        open={confirm === 'publish'}
        title="Publish this comic?"
        confirmLabel="Publish"
        busy={saving}
        onConfirm={() => save({ status: 'published' }, 'Published.')}
        onClose={() => setConfirm(null)}
      >
        <p>
          {f.access === 'public' ? 'Anyone will be able to find and read it.' : f.access === 'registered' ? 'Visitors with a reader account will be able to read it.' : 'Its access is set to Private, so only staff will see it until you change that.'} You confirmed that you hold the rights to it.
        </p>
      </ConfirmDialog>
      <ConfirmDialog open={confirm === 'rebuild'} title="Rebuild all pages?" confirmLabel="Rebuild" danger onConfirm={() => void reprocess('full')} onClose={() => setConfirm(null)}>
        <p>Every page is made again from the uploaded file. Pages you reordered, replaced or deleted go back to how the file had them. Your other edits are kept.</p>
      </ConfirmDialog>
    </>
  );
}

/** The pages in reading order: drag to reorder (or use the buttons), replace one, delete one, or use one as the cover */
function PagesPanel({ detail, locked, onChange }: { detail: ComicDetail; locked: boolean; onChange: (d: ComicDetail) => void }) {
  const toast = useToast();
  const [rev, setRev] = useState(0);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const pages = detail.pages;

  const fail = (e: unknown) => toast(e instanceof ApiError ? (e.fields?.file ?? e.message) : 'That did not work.', 'error');

  async function reorder(order: string[]) {
    try {
      onChange(await patch<ComicDetail>(`/comics/${detail.id}/pages/order`, { order }));
      setRev((r) => r + 1);
    } catch (e) {
      fail(e);
    }
  }
  const move = (id: string, delta: number) => {
    const ids = pages.map((p) => p.id);
    const from = ids.indexOf(id);
    const to = from + delta;
    if (to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]!);
    void reorder(ids);
  };
  const dropOn = (target: string) => {
    if (!drag || drag === target) return;
    const ids = pages.map((p) => p.id).filter((i) => i !== drag);
    ids.splice(ids.indexOf(target), 0, drag);
    void reorder(ids);
  };

  async function replace(pageId: string, file: File) {
    const fd = new FormData();
    fd.append('file', file);
    try {
      onChange(await api<ComicDetail>('POST', `/comics/${detail.id}/pages/${pageId}/replace`, { form: fd }));
      setRev((r) => r + 1);
    } catch (e) {
      fail(e);
    }
  }
  async function remove(pageId: string) {
    try {
      onChange(await api<ComicDetail>('DELETE', `/comics/${detail.id}/pages/${pageId}`));
      setRev((r) => r + 1);
    } catch (e) {
      fail(e);
    }
    setDel(null);
  }
  async function asCover(pageNo: number) {
    try {
      onChange(await post<ComicDetail>(`/comics/${detail.id}/cover/from-page`, { pageNo }));
    } catch (e) {
      fail(e);
    }
  }

  return (
    <Card className="mt-5" aria-label="Pages">
      <h2 className="text-base font-semibold">Pages ({pages.length})</h2>
      <p className="mt-1 text-sm text-[var(--a-ink2)]">{locked ? 'Page numbers are stable: they follow this order.' : 'Drag a page to move it, or use the arrows. Page numbers follow this order.'}</p>
      {pages.length === 0 ? (
        <p className="mt-4 text-sm text-[var(--a-ink2)]">No pages yet. They appear here once the file has been read.</p>
      ) : (
        <ol className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {pages.map((p, i) => (
            <li
              key={p.id}
              draggable={!locked}
              onDragStart={() => setDrag(p.id)}
              onDragEnd={() => (setDrag(null), setOver(null))}
              onDragOver={(e) => (e.preventDefault(), setOver(p.id))}
              onDrop={(e) => (e.preventDefault(), setOver(null), dropOn(p.id))}
              className={cx('rounded-xl bg-[var(--a-sunk-soft)] p-1.5', over === p.id && drag !== p.id && 'ring-2 ring-[var(--a-jade-ink)]', drag === p.id && 'opacity-50')}
            >
              <div className="relative">
                <img src={assetUrl(`${p.thumbUrl}?r=${rev}`)!} alt={`Page ${p.pageNo}`} loading="lazy" className="aspect-[2/3] w-full rounded-lg bg-white object-contain" />
                <span className="absolute left-1 top-1 rounded-full bg-black/70 px-2 py-0.5 text-xs font-medium text-white">{p.pageNo}</span>
                {p.spread && <span className="absolute right-1 top-1 rounded-full bg-[var(--a-jade-ink)] px-2 py-0.5 text-xs font-medium text-white">Spread</span>}
              </div>
              {!locked && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  <button type="button" onClick={() => move(p.id, -1)} disabled={i === 0} aria-label={`Move page ${p.pageNo} earlier`} className="cursor-pointer rounded-lg bg-white px-2 py-1 text-xs hover:bg-[var(--a-sunk)] disabled:opacity-40">
                    ←
                  </button>
                  <button type="button" onClick={() => move(p.id, 1)} disabled={i === pages.length - 1} aria-label={`Move page ${p.pageNo} later`} className="cursor-pointer rounded-lg bg-white px-2 py-1 text-xs hover:bg-[var(--a-sunk)] disabled:opacity-40">
                    →
                  </button>
                  <label className="cursor-pointer rounded-lg bg-white px-2 py-1 text-xs hover:bg-[var(--a-sunk)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--a-jade-ink)]">
                    Replace
                    <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" aria-label={`Replace page ${p.pageNo}`} onChange={(e) => (e.target.files?.[0] && void replace(p.id, e.target.files[0]), (e.target.value = ''))} />
                  </label>
                  <button type="button" onClick={() => void asCover(p.pageNo)} className="cursor-pointer rounded-lg bg-white px-2 py-1 text-xs hover:bg-[var(--a-sunk)]" aria-label={`Use page ${p.pageNo} as the cover`}>
                    Cover
                  </button>
                  <button type="button" onClick={() => setDel(p.id)} disabled={pages.length <= 1} className="cursor-pointer rounded-lg bg-white px-2 py-1 text-xs text-[var(--a-bad)] hover:bg-[var(--a-bad-bg)] disabled:opacity-40" aria-label={`Delete page ${p.pageNo}`}>
                    ✕
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      <ConfirmDialog open={del !== null} title="Delete this page?" confirmLabel="Delete page" danger onConfirm={() => del && void remove(del)} onClose={() => setDel(null)}>
        <p>Page {pages.find((p) => p.id === del)?.pageNo} is removed and the pages after it move up by one. Bookmarks on later pages will point one page too far.</p>
      </ConfirmDialog>
    </Card>
  );
}
