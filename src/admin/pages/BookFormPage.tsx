import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import {
  ApiError,
  api,
  assetUrl,
  get,
  patch,
  post,
  type Author,
  type Availability,
  type Book,
  type BookFormat,
  type BookLink,
  type BookStatus,
  categoryLabel, type Category,
  type Confidence,
  type Detected,
  type DocumentItem,
  type DocumentResult,
  type LinkKind,
  type MediaItem,
  type Permission,
  type ReadingLevel,
  type Tag,
} from '../api';
import { useAuth } from '../auth';
import { Link, navigate, useLocation } from '../router';
import { Badge, Button, Card, ConfirmDialog, ErrorNotice, Field, Loading, PageHeader, SelectInput, TextArea, TextInput, formatDateTime, useLoad, useToast } from '../ui';
import { STATUS_LABEL } from './BooksPage';

interface FormState {
  title: string;
  shortDescription: string;
  description: string;
  isbn: string;
  publisher: string;
  language: string;
  publishedYear: string;
  pages: string;
  rating: string;
  categoryId: string;
  authorIds: string[];
  tagIds: string[];
  readingLevel: ReadingLevel | '';
  formats: BookFormat[];
  price: string;
  currency: string;
  availability: Availability;
  status: BookStatus;
  featured: boolean;
  coverMediaId: string | null;
  metaTitle: string;
  metaDescription: string;
  links: BookLink[];
}

const EMPTY: FormState = {
  title: '',
  shortDescription: '',
  description: '',
  isbn: '',
  publisher: '',
  language: 'English',
  publishedYear: '',
  pages: '',
  rating: '',
  categoryId: '',
  authorIds: [],
  tagIds: [],
  readingLevel: '',
  formats: [],
  price: '',
  currency: 'USD',
  availability: 'available',
  status: 'draft',
  featured: false,
  coverMediaId: null,
  metaTitle: '',
  metaDescription: '',
  links: [],
};

const fromBook = (b: Book): FormState => ({
  title: b.title,
  shortDescription: b.shortDescription ?? '',
  description: b.description ?? '',
  isbn: b.isbn ?? '',
  publisher: b.publisher ?? '',
  language: b.language,
  publishedYear: b.publishedYear?.toString() ?? '',
  pages: b.pages?.toString() ?? '',
  rating: b.rating?.toString() ?? '',
  categoryId: b.categoryId ?? '',
  authorIds: b.authors.map((a) => a.id),
  tagIds: b.tags.map((t) => t.id),
  readingLevel: b.readingLevel ?? '',
  formats: b.formats,
  price: b.price?.toString() ?? '',
  currency: b.currency,
  availability: b.availability,
  status: b.status,
  featured: b.featured,
  coverMediaId: b.coverMediaId,
  metaTitle: b.metaTitle ?? '',
  metaDescription: b.metaDescription ?? '',
  links: b.links.map(({ kind, label, url }) => ({ kind, label, url })),
});

const num = (v: string) => (v.trim() === '' ? null : Number(v));
const text = (v: string) => v.trim() || null;

/** form state → the API's field values */
const toPayload = (f: FormState) => ({
  title: f.title.trim(),
  shortDescription: text(f.shortDescription),
  description: text(f.description),
  isbn: text(f.isbn),
  publisher: text(f.publisher),
  language: f.language.trim(),
  publishedYear: num(f.publishedYear),
  pages: num(f.pages),
  rating: num(f.rating),
  categoryId: f.categoryId || null,
  authorIds: f.authorIds,
  tagIds: f.tagIds,
  readingLevel: f.readingLevel || null,
  formats: f.formats,
  price: num(f.price),
  currency: f.currency.trim().toUpperCase(),
  availability: f.availability,
  status: f.status,
  featured: f.featured,
  coverMediaId: f.coverMediaId,
  metaTitle: text(f.metaTitle),
  metaDescription: text(f.metaDescription),
  links: f.links.map((l) => ({ kind: l.kind, label: l.label.trim(), url: l.url.trim() })),
});
type Payload = ReturnType<typeof toPayload>;

/** which permission lets a role edit each field (mirrors the server, which enforces it) */
const FIELD_PERMISSION: Record<keyof Payload, Permission> = {
  title: 'books:update',
  shortDescription: 'books:edit_content',
  description: 'books:edit_content',
  isbn: 'books:update',
  publisher: 'books:update',
  language: 'books:update',
  publishedYear: 'books:update',
  pages: 'books:update',
  rating: 'books:update',
  categoryId: 'books:update',
  authorIds: 'books:update',
  tagIds: 'books:update',
  readingLevel: 'books:update',
  formats: 'books:update',
  price: 'books:update',
  currency: 'books:update',
  availability: 'books:update',
  status: 'books:update',
  featured: 'books:feature',
  coverMediaId: 'books:edit_content',
  metaTitle: 'books:edit_content',
  metaDescription: 'books:edit_content',
  links: 'books:edit_content',
};

const FORMATS: Array<[BookFormat, string]> = [
  ['physical', 'Physical (hardcover / paperback)'],
  ['ebook', 'eBook'],
  ['audiobook', 'Audiobook'],
];
const AVAILABILITY_OPTIONS: Array<[Availability, string]> = [
  ['available', 'Available'],
  ['out_of_stock', 'Out of stock'],
  ['preorder', 'Pre-order'],
  ['coming_soon', 'Coming soon'],
  ['unavailable', 'Unavailable'],
];
const LINK_KINDS: Array<[LinkKind, string]> = [
  ['buy', 'Buy'],
  ['read', 'Read online'],
  ['listen', 'Listen'],
  ['other', 'Other'],
];

/** the little note under a field that was filled in from the uploaded PDF, and the highlight when it needs a look */
const CONF_LABEL: Record<Confidence, string> = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };
const CONF_TONE: Record<Confidence, 'green' | 'amber' | 'red'> = { high: 'green', medium: 'amber', low: 'red' };

function Annotated({ res, k, label, edited, className, children }: { res: DocumentResult | null; k: keyof DocumentResult | string; label?: string; edited: boolean; className?: string; children: ReactNode }) {
  if (!res) return <div className={className}>{children}</div>;
  const d = (res as unknown as Record<string, Detected<unknown> | undefined>)[k];
  const missing = res.missing.includes(k);
  const low = res.lowConfidence.includes(k) || d?.confidence === 'low';
  const needsLook = (missing || low) && !edited;
  return (
    <div className={[className, needsLook ? 'rounded-xl ring-2 ring-[#f0c980] ring-offset-4 ring-offset-[#f3f6fd]' : ''].filter(Boolean).join(' ')}>
      {children}
      <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
        {edited ? (
          <Badge tone="blue">Edited by you</Badge>
        ) : d ? (
          <>
            <Badge tone="blue">{label ?? 'Auto-detected'}</Badge>
            <Badge tone={CONF_TONE[d.confidence]}>{CONF_LABEL[d.confidence]}</Badge>
            <span className="text-[var(--a-ink2)]">
              From {d.source}. {d.note ?? ''}
            </span>
          </>
        ) : (
          <Badge tone="amber">Not found: please fill this in</Badge>
        )}
      </p>
    </div>
  );
}

const fmtBytes = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function BookFormPage({ id }: { id?: string }) {
  const { can } = useAuth();
  const toast = useToast();
  const isNew = !id;
  const [form, setForm] = useState<FormState>(EMPTY);
  const [saved, setSaved] = useState<Book | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [authorFilter, setAuthorFilter] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newTag, setNewTag] = useState('');
  const [fileLabel, setFileLabel] = useState('');
  const [fileBusy, setFileBusy] = useState(false);
  const [extraAuthors, setExtraAuthors] = useState<Author[]>([]);
  const [extraTags, setExtraTags] = useState<Tag[]>([]);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [confirmPublish, setConfirmPublish] = useState(false);
  const prefilled = useRef<string | null>(null);
  const { search } = useLocation();
  const docId = isNew ? search.get('document') : null;

  const book = useLoad(() => (id ? get<Book>(`/books/${id}`) : Promise.resolve(null)), [id]);
  const docState = useLoad(() => (docId ? get<DocumentItem>(`/documents/${docId}`) : Promise.resolve(null)), [docId]);
  const doc = docState.data ?? null;
  const res = doc?.status === 'ready' ? doc.result : null;
  const categories = useLoad(() => get<{ items: Category[] }>('/categories'), []);
  const authors = useLoad(() => get<{ items: Author[] }>('/authors'), []);
  const tags = useLoad(() => get<{ items: Tag[] }>('/tags'), []);

  useEffect(() => {
    document.title = `${isNew ? 'Add book' : 'Edit book'} · OpenShelves Admin`;
  }, [isNew]);

  useEffect(() => {
    if (book.data) {
      setSaved(book.data);
      setForm(fromBook(book.data));
      setCoverPreview(assetUrl(book.data.thumbUrl));
    }
  }, [book.data]);

  // fill the form from the uploaded PDF, once
  useEffect(() => {
    if (!doc || !isNew || prefilled.current === doc.id) return;
    if (doc.bookId) {
      navigate(`/admin/books/${doc.bookId}`, { replace: true }); // already turned into a book
      return;
    }
    const r = doc.result;
    if (doc.status !== 'ready' || !r) return;
    prefilled.current = doc.id;
    setForm({
      ...EMPTY,
      title: r.title?.value ?? '',
      language: r.language?.value ?? '',
      pages: r.pages ? String(r.pages.value) : '',
      publishedYear: r.publishedYear ? String(r.publishedYear.value) : '',
      isbn: r.isbn?.value ?? '',
      categoryId: r.category?.value.id ?? '',
      authorIds: (r.authors?.value ?? []).map((a) => a.authorId).filter((x): x is string => Boolean(x)),
      description: r.description?.value ?? '',
      coverMediaId: doc.coverMediaId,
      status: 'draft', // always: nothing is published until you say so
    });
    setCoverPreview(assetUrl(doc.coverUrl));
  }, [doc, isNew]);

  const trashed = Boolean(saved?.deletedAt);
  const editable = (k: keyof Payload) => !trashed && can(FIELD_PERMISSION[k]);
  const allAuthors = useMemo(() => [...(authors.data?.items ?? []), ...extraAuthors].sort((a, b) => a.name.localeCompare(b.name)), [authors.data, extraAuthors]);
  const allTags = useMemo(() => [...(tags.data?.items ?? []), ...extraTags].sort((a, b) => a.name.localeCompare(b.name)), [tags.data, extraTags]);
  const visibleAuthors = allAuthors.filter((a) => a.name.toLowerCase().includes(authorFilter.toLowerCase()) || form.authorIds.includes(a.id));

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setTouched((t) => new Set(t).add(k));
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const original = useMemo(() => (saved ? toPayload(fromBook(saved)) : null), [saved]);
  const dirty = isNew ? form.title.trim() !== '' : original !== null && JSON.stringify(toPayload(form)) !== JSON.stringify(original);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function onCover(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setErrors((x) => ({ ...x, coverMediaId: '' }));
    try {
      const fd = new FormData();
      fd.append('altText', `Cover of ${form.title || 'book'}`);
      fd.append('file', file);
      const m = await api<MediaItem>('POST', '/media', { form: fd });
      set('coverMediaId', m.id);
      setCoverPreview(assetUrl(m.thumbUrl));
    } catch (err) {
      setErrors((x) => ({ ...x, coverMediaId: err instanceof ApiError ? (err.fields.file ?? err.message) : 'Upload failed.' }));
    } finally {
      setUploading(false);
    }
  }

  async function addAuthor(suggested?: string) {
    const name = (suggested ?? newAuthor).trim();
    if (!name) return;
    try {
      const a = await post<Author>('/authors', { name });
      setExtraAuthors((x) => [...x, a]);
      set('authorIds', [...form.authorIds, a.id]);
      if (!suggested) setNewAuthor('');
    } catch (err) {
      setErrors((x) => ({ ...x, newAuthor: err instanceof ApiError ? err.message : 'Could not add the author.' }));
    }
  }

  async function addTag() {
    const name = newTag.trim();
    if (!name) return;
    try {
      const t = await post<Tag>('/tags', { name });
      setExtraTags((x) => [...x, t]);
      set('tagIds', [...form.tagIds, t.id]);
      setNewTag('');
    } catch (err) {
      setErrors((x) => ({ ...x, newTag: err instanceof ApiError ? (err.fields.name ?? err.message) : 'Could not add the tag.' }));
    }
  }

  async function uploadFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !id) return;
    setFileBusy(true);
    setErrors((x) => ({ ...x, file: '' }));
    try {
      const fd = new FormData();
      if (fileLabel.trim()) fd.append('label', fileLabel.trim());
      fd.append('file', file);
      const updated = await api<Book>('POST', `/books/${id}/files`, { form: fd });
      setSaved((s) => (s ? { ...s, files: updated.files } : updated));
      setFileLabel('');
      toast('File added.');
    } catch (err) {
      setErrors((x) => ({ ...x, file: err instanceof ApiError ? (err.fields.file ?? err.message) : 'Upload failed.' }));
    } finally {
      setFileBusy(false);
    }
  }

  async function removeFile(fileId: string) {
    if (!id) return;
    try {
      const updated = await api<Book>('DELETE', `/books/${id}/files/${fileId}`);
      setSaved((s) => (s ? { ...s, files: updated.files } : updated));
      toast('File removed.');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not remove the file.', 'error');
    }
  }

  async function restore() {
    if (!id) return;
    try {
      await post(`/books/${id}/restore`);
      toast('Book restored.');
      book.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not restore.', 'error');
    }
  }

  /** a new book is saved as a draft unless you publish it; an existing one is updated */
  async function save(mode: 'draft' | 'preview' | 'publish' | 'update') {
    setBusy(true);
    setErrors({});
    setFormError('');
    try {
      const payload = toPayload(form);
      if (isNew) {
        const status = mode === 'publish' ? 'published' : 'draft';
        const created = await post<Book>('/books', { ...payload, status, ...(doc ? { documentId: doc.id } : {}) });
        toast(status === 'published' ? `Published “${created.title}”.` : `Saved “${created.title}” as a draft.`);
        setSaved(created);
        navigate(mode === 'preview' ? `/admin/books/${created.id}/preview` : '/admin/books');
      } else {
        // send only what changed, so a role is never refused for a field it did not touch
        const changes = Object.fromEntries(Object.entries(payload).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(original?.[k as keyof Payload])));
        if (Object.keys(changes).length === 0) return;
        const updated = await patch<Book>(`/books/${id}`, changes);
        setSaved(updated);
        setForm(fromBook(updated));
        toast('Changes saved.');
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setFormError(err.message);
      } else setFormError('Something went wrong. Try again.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(isNew ? 'draft' : 'update');
  };

  if (book.error) return <ErrorNotice error={book.error} onRetry={book.reload} />;
  if (!isNew && !saved) return <Loading />;
  if (docId && docState.loading && !doc) return <Loading label="Loading the uploaded document…" />;
  if (docState.error) return <ErrorNotice error={docState.error} onRetry={docState.reload} />;

  const limited = !isNew && !trashed && !can('books:update');
  const metaTitleShown = form.metaTitle || `${form.title || 'Book title'} by ${allAuthors.filter((a) => form.authorIds.includes(a.id)).map((a) => a.name).join(', ') || 'Author'} · OpenShelves`;

  return (
    <>
      <PageHeader
        title={isNew ? 'Add a book' : (saved?.title ?? 'Edit book')}
        description={isNew ? 'Fill in the details. New books start as drafts.' : saved ? `Last edited ${formatDateTime(saved.updatedAt)}${saved.updatedByName ? ` by ${saved.updatedByName}` : ''}` : undefined}
        actions={
          <>
            {!isNew && (
              <Button variant="secondary" onClick={() => navigate(`/admin/books/${id}/preview`)}>
                Preview
              </Button>
            )}
            <Link to="/admin/books" className="text-sm text-[var(--a-jade-ink)] underline">
              Back to books
            </Link>
          </>
        }
      />
      {trashed && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--a-warn-bg)] px-4 py-3 text-sm text-[var(--a-warn)]">
          <span>This book is in the trash and hidden from the public site. Restore it to edit it.</span>
          {can('books:delete') && <Button onClick={restore}>Restore book</Button>}
        </div>
      )}
      {limited && (
        <p className="mb-4 rounded-xl bg-[var(--a-info-bg)] px-4 py-3 text-sm text-[var(--a-info)]" role="note">
          Your role can edit descriptions, cover, links, sample files, SEO text and the featured setting. Other fields are read-only.
        </p>
      )}
      {formError && (
        <div role="alert" className="mb-4 rounded-xl border border-[var(--a-bad-line)] bg-[var(--a-bad-bg)] px-4 py-3 text-sm text-[var(--a-bad)]">
          {formError}
        </div>
      )}

      {isNew && doc && (
        <div className="mb-5 space-y-2">
          {doc.status === 'ready' && res ? (
            <div role="note" className="rounded-2xl bg-white p-4 text-sm adm-clay-sm">
              <p className="font-medium">Filled in from “{doc.originalName}”.</p>
              <p className="mt-1 text-[var(--a-ink)]">Check every field before you save. Fields outlined in yellow were not found or are uncertain. Nothing is published: this saves as a draft unless you choose Publish.</p>
              {res.warnings.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-[var(--a-warn)]">
                  {res.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              {doc.duplicateOf && <p className="mt-2 text-[var(--a-warn)]">This file matches “{doc.duplicateOf.name}”, which you uploaded before. Saving would create a duplicate.</p>}
            </div>
          ) : (
            <div role="alert" className="rounded-2xl bg-[var(--a-warn-bg)] p-4 text-sm text-[var(--a-warn)]">
              {doc.status === 'failed' ? doc.error : 'This document is still being read.'}{' '}
              <Link to="/admin/books/upload" className="underline">
                Back to the uploads
              </Link>
            </div>
          )}
        </div>
      )}

      <form onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card aria-labelledby="basics">
            <h2 id="basics" className="mb-4 text-base font-semibold">
              Title and descriptions
            </h2>
            <div className="space-y-4">
              <Annotated res={res} k="title" edited={touched.has('title')}>
                <TextInput label="Title" required value={form.title} onChange={(e) => set('title', e.target.value)} error={errors.title} disabled={!editable('title')} maxLength={255} />
              </Annotated>
              <TextArea label="Short description (cards and listings)" value={form.shortDescription} onChange={(e) => set('shortDescription', e.target.value)} error={errors.shortDescription} disabled={!editable('shortDescription')} maxLength={300} className="" hint={`${form.shortDescription.length}/300. One or two sentences shown on book cards.`} />
              <Annotated res={res} k="description" edited={touched.has('description')} label={res?.description?.method === 'ai' ? 'AI suggested' : 'Auto-generated summary'}>
                <TextArea label="Long description (detail page)" value={form.description} onChange={(e) => set('description', e.target.value)} error={errors.description} disabled={!editable('description')} maxLength={20000} hint="Shown on the book's page. Leave a blank line between paragraphs." />
              </Annotated>
            </div>
          </Card>

          <Card aria-labelledby="pub">
            <h2 id="pub" className="mb-4 text-base font-semibold">
              Publication details
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput label="Publisher" value={form.publisher} onChange={(e) => set('publisher', e.target.value)} error={errors.publisher} disabled={!editable('publisher')} maxLength={160} />
              <Annotated res={res} k="language" edited={touched.has('language')}>
                <TextInput label="Language" required value={form.language} onChange={(e) => set('language', e.target.value)} error={errors.language} disabled={!editable('language')} />
              </Annotated>
              <Annotated res={res} k="publishedYear" edited={touched.has('publishedYear')}>
                <TextInput label="Year published" type="number" value={form.publishedYear} onChange={(e) => set('publishedYear', e.target.value)} error={errors.publishedYear} disabled={!editable('publishedYear')} />
              </Annotated>
              <Annotated res={res} k="pages" edited={touched.has('pages')}>
                <TextInput label="Pages" type="number" min={1} value={form.pages} onChange={(e) => set('pages', e.target.value)} error={errors.pages} disabled={!editable('pages')} />
              </Annotated>
              <Annotated res={res} k="isbn" edited={touched.has('isbn')}>
                <TextInput label="ISBN" value={form.isbn} onChange={(e) => set('isbn', e.target.value)} error={errors.isbn} disabled={!editable('isbn')} hint="10 or 13 digits" />
              </Annotated>
              <div>
                <TextInput label="Rating (0–5)" type="number" step="0.1" min={0} max={5} value={form.rating} onChange={(e) => set('rating', e.target.value)} error={errors.rating} disabled={!editable('rating')} />
                {res && <p className="mt-1.5 text-xs text-[var(--a-ink2)]">Not read from the PDF: add a rating only if you have one.</p>}
              </div>
            </div>
          </Card>

          <Card aria-labelledby="class">
            <h2 id="class" className="mb-4 text-base font-semibold">
              Genre, reading level and tags
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Annotated res={res} k="category" edited={touched.has('categoryId')}>
                <SelectInput label="Genre / category" value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)} error={errors.categoryId} disabled={!editable('categoryId')}>
                  <option value="">No category</option>
                  {categories.data?.items.map((c) => (
                    <option key={c.id} value={c.id}>
                      {categoryLabel(c, categories.data!.items)}
                    </option>
                  ))}
                </SelectInput>
              </Annotated>
              <SelectInput label="Reading level" value={form.readingLevel} onChange={(e) => set('readingLevel', e.target.value as ReadingLevel | '')} error={errors.readingLevel} disabled={!editable('readingLevel')}>
                <option value="">Not set</option>
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </SelectInput>
            </div>
            <fieldset className="mt-4" disabled={!editable('tagIds')}>
              <legend className="mb-1.5 text-sm font-medium">Tags</legend>
              {errors.tagIds && <p className="mb-2 text-xs font-medium text-[var(--a-bad)]">{errors.tagIds}</p>}
              <div className="flex flex-wrap gap-2">
                {allTags.length === 0 && <p className="text-sm text-[var(--a-ink2)]">No tags yet.</p>}
                {allTags.map((t) => (
                  <label key={t.id} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${form.tagIds.includes(t.id) ? 'adm-solid' : 'border-[var(--a-line)] bg-white'}`}>
                    <input type="checkbox" className="sr-only" checked={form.tagIds.includes(t.id)} onChange={(e) => set('tagIds', e.target.checked ? [...form.tagIds, t.id] : form.tagIds.filter((x) => x !== t.id))} />
                    #{t.name}
                  </label>
                ))}
              </div>
              {can('taxonomy:manage') && editable('tagIds') && (
                <div className="mt-3 flex items-end gap-2">
                  <TextInput className="flex-1" label="Add a new tag" value={newTag} onChange={(e) => setNewTag(e.target.value)} error={errors.newTag} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addTag())} />
                  <Button variant="secondary" onClick={addTag} disabled={!newTag.trim()}>
                    Add
                  </Button>
                </div>
              )}
            </fieldset>
          </Card>

          <Card aria-labelledby="authors-heading">
            <h2 id="authors-heading" className="mb-1 text-base font-semibold">
              Authors
            </h2>
            <p className="mb-3 text-xs text-[var(--a-ink2)]">Tick everyone credited on this book. The order they were added is the order shown.</p>
            {res && (
              <div className="mb-4">
                <Annotated res={res} k="authors" edited={touched.has('authorIds')}>
                  <span />
                </Annotated>
                {(res.authors?.value ?? [])
                  .filter((a) => !a.authorId && !extraAuthors.some((x) => x.name === a.name))
                  .map((a) => (
                    <div key={a.name} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--a-warn-bg)] px-3 py-2 text-sm text-[var(--a-warn)]">
                      <span>
                        New author suggested: <strong>{a.name}</strong> (not in your authors yet)
                      </span>
                      {can('taxonomy:manage') ? (
                        <Button variant="secondary" className="px-3 py-1" onClick={() => addAuthor(a.name)}>
                          Add as a new author
                        </Button>
                      ) : (
                        <span className="text-xs">Ask a Librarian to add this author.</span>
                      )}
                    </div>
                  ))}
              </div>
            )}
            {errors.authorIds && <p className="mb-2 text-xs font-medium text-[var(--a-bad)]">{errors.authorIds}</p>}
            <TextInput label="Find an author" type="search" value={authorFilter} onChange={(e) => setAuthorFilter(e.target.value)} disabled={!editable('authorIds')} />
            <fieldset className="mt-3 max-h-56 overflow-y-auto rounded-xl border border-[var(--a-line)] p-2" disabled={!editable('authorIds')}>
              <legend className="sr-only">Authors</legend>
              {visibleAuthors.length === 0 && <p className="p-2 text-sm text-[var(--a-ink2)]">No authors found.</p>}
              {visibleAuthors.map((a) => (
                <label key={a.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-[var(--a-sunk-soft)]">
                  <input type="checkbox" className="h-4 w-4" checked={form.authorIds.includes(a.id)} onChange={(e) => set('authorIds', e.target.checked ? [...form.authorIds, a.id] : form.authorIds.filter((x) => x !== a.id))} />
                  {a.name}
                </label>
              ))}
            </fieldset>
            {can('taxonomy:manage') && editable('authorIds') && (
              <div className="mt-3 flex items-end gap-2">
                <TextInput className="flex-1" label="Add a new author" value={newAuthor} onChange={(e) => setNewAuthor(e.target.value)} error={errors.newAuthor} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addAuthor())} />
                <Button variant="secondary" onClick={() => addAuthor()} disabled={!newAuthor.trim()}>
                  Add
                </Button>
              </div>
            )}
          </Card>

          <Card aria-labelledby="sell">
            <h2 id="sell" className="mb-4 text-base font-semibold">
              Format, price and availability
            </h2>
            <fieldset disabled={!editable('formats')}>
              <legend className="mb-1.5 text-sm font-medium">Formats</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {FORMATS.map(([v, label]) => (
                  <label key={v} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4" checked={form.formats.includes(v)} onChange={(e) => set('formats', e.target.checked ? [...form.formats, v] : form.formats.filter((x) => x !== v))} />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <TextInput label="Price (optional)" type="number" step="0.01" min={0} value={form.price} onChange={(e) => set('price', e.target.value)} error={errors.price} disabled={!editable('price')} />
              <TextInput label="Currency" value={form.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} error={errors.currency} disabled={!editable('currency')} maxLength={3} hint="3-letter code" />
              <SelectInput label="Availability" value={form.availability} onChange={(e) => set('availability', e.target.value as Availability)} error={errors.availability} disabled={!editable('availability')}>
                {AVAILABILITY_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </SelectInput>
            </div>
          </Card>

          <Card aria-labelledby="links-h">
            <h2 id="links-h" className="mb-1 text-base font-semibold">
              Purchase and reading links
            </h2>
            <p className="mb-3 text-xs text-[var(--a-ink2)]">Links to other sites. “Buy” links become the main buttons on the book page. Only http(s) addresses are accepted.</p>
            {errors.links && <p className="mb-2 text-xs font-medium text-[var(--a-bad)]">{errors.links}</p>}
            <ul className="space-y-3">
              {form.links.map((l, i) => (
                <li key={i} className="grid gap-2 rounded-xl border border-[var(--a-line)] p-3 sm:grid-cols-[8rem_1fr_2fr_auto]">
                  <SelectInput label="Type" value={l.kind} disabled={!editable('links')} onChange={(e) => set('links', form.links.map((x, j) => (j === i ? { ...x, kind: e.target.value as LinkKind } : x)))}>
                    {LINK_KINDS.map(([v, lab]) => (
                      <option key={v} value={v}>
                        {lab}
                      </option>
                    ))}
                  </SelectInput>
                  <TextInput label="Button text" value={l.label} maxLength={80} disabled={!editable('links')} onChange={(e) => set('links', form.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                  <TextInput label="Address" type="url" value={l.url} placeholder="https://" disabled={!editable('links')} onChange={(e) => set('links', form.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                  <div className="flex items-end">
                    <Button variant="ghost" className="text-[var(--a-bad)]" disabled={!editable('links')} onClick={() => set('links', form.links.filter((_, j) => j !== i))} aria-label={`Remove link ${i + 1}`}>
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            {editable('links') && form.links.length < 12 && (
              <Button variant="secondary" className="mt-3" onClick={() => set('links', [...form.links, { kind: 'buy', label: 'Buy this book', url: '' }])}>
                Add a link
              </Button>
            )}
          </Card>

          <Card aria-labelledby="files-h">
            <h2 id="files-h" className="mb-1 text-base font-semibold">
              Sample chapters and audio
            </h2>
            <p className="mb-3 text-xs text-[var(--a-ink2)]">Upload a PDF sample chapter or an MP3, M4A, OGG or WAV audio sample (up to 25 MB each). Visitors can read or play them on the book page.</p>
            {isNew ? (
              <p className="rounded-xl bg-[var(--a-sunk-soft)] px-4 py-3 text-sm text-[var(--a-ink2)]">Create the book first, then you can add sample files.</p>
            ) : (
              <>
                {errors.file && <p className="mb-2 text-xs font-medium text-[var(--a-bad)]">{errors.file}</p>}
                <ul className="space-y-2">
                  {saved?.files.map((f) => (
                    <li key={f.id} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--a-line)] px-3 py-2 text-sm">
                      <span className="min-w-0 truncate">
                        <span aria-hidden="true">{f.kind === 'pdf' ? '📄' : '🎧'}</span> <span className="font-medium">{f.label}</span> <span className="text-[var(--a-ink2)]">· {f.kind === 'pdf' ? 'PDF' : 'Audio'} · {fmtBytes(f.bytes)}</span>
                      </span>
                      <span className="flex flex-none gap-1">
                        <a href={assetUrl(f.url)!} target="_blank" rel="noreferrer" className="rounded-full px-3 py-1.5 text-sm text-[var(--a-jade-ink)] underline">
                          Open
                        </a>
                        {editable('links') && (
                          <Button variant="ghost" className="px-3 py-1.5 text-[var(--a-bad)]" onClick={() => removeFile(f.id)} aria-label={`Remove ${f.label}`}>
                            Remove
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                  {saved?.files.length === 0 && <li className="text-sm text-[var(--a-ink2)]">No sample files yet.</li>}
                </ul>
                {editable('links') && can('media:upload') && (
                  <div className="mt-4 grid items-end gap-3 sm:grid-cols-2">
                    <TextInput label="Label (optional)" value={fileLabel} onChange={(e) => setFileLabel(e.target.value)} placeholder="Chapter one" maxLength={120} />
                    <Field label="Choose a file">
                      {({ id: fid }) => <input id={fid} type="file" accept="application/pdf,audio/mpeg,audio/mp4,audio/ogg,audio/wav,.pdf,.mp3,.m4a,.ogg,.wav" onChange={uploadFile} disabled={fileBusy} className="block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-[var(--a-jade)] file:px-4 file:py-2 file:text-sm file:font-medium file:text-[#0e3a2e]" />}
                    </Field>
                  </div>
                )}
                {fileBusy && (
                  <p role="status" className="mt-2 text-xs text-[var(--a-ink2)]">
                    Uploading…
                  </p>
                )}
              </>
            )}
          </Card>

          <Card aria-labelledby="seo-h">
            <h2 id="seo-h" className="mb-1 text-base font-semibold">
              Search engines and sharing
            </h2>
            <p className="mb-4 text-xs text-[var(--a-ink2)]">Optional. When empty, the title, authors and short description are used. The cover is the sharing image.</p>
            <div className="space-y-4">
              <TextInput label="Meta title" value={form.metaTitle} onChange={(e) => set('metaTitle', e.target.value)} error={errors.metaTitle} disabled={!editable('metaTitle')} maxLength={120} hint={`${form.metaTitle.length}/120. Aim for under 60 characters.`} />
              <TextArea label="Meta description" value={form.metaDescription} onChange={(e) => set('metaDescription', e.target.value)} error={errors.metaDescription} disabled={!editable('metaDescription')} maxLength={320} hint={`${form.metaDescription.length}/320. Aim for under 160 characters.`} />
            </div>
            <div className="mt-4 rounded-xl bg-[var(--a-sunk-soft)] p-4" aria-label="Search result preview">
              <p className="text-xs text-[var(--a-ink2)]">openshelves.online › books › {saved?.slug ?? 'your-book'}</p>
              <p className="mt-0.5 text-base font-medium text-[#1a0dab]">{metaTitleShown.slice(0, 70)}</p>
              <p className="mt-0.5 text-sm text-[var(--a-ink)]">{(form.metaDescription || form.shortDescription || form.description || 'Your description appears here.').slice(0, 160)}</p>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card aria-labelledby="publishing">
            <h2 id="publishing" className="mb-4 text-base font-semibold">
              Publishing
            </h2>
            <div className="space-y-4">
              <SelectInput label="Status" value={form.status} onChange={(e) => set('status', e.target.value as BookStatus)} error={errors.status} disabled={!editable('status')}>
                <option value="draft">Draft: not visible on the site</option>
                <option value="published">Published</option>
                <option value="coming_soon">Coming soon: visible, with a label</option>
                <option value="archived">Archived: hidden, kept for records</option>
              </SelectInput>
              <label className="flex cursor-pointer items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4" checked={form.featured} onChange={(e) => set('featured', e.target.checked)} disabled={!editable('featured')} />
                <span>
                  <span className="font-medium">Featured</span>
                  <span className="block text-xs text-[var(--a-ink2)]">Highlight this book on the library page. Set the order under Featured order.</span>
                </span>
              </label>
              {errors.featured && <p className="text-xs font-medium text-[var(--a-bad)]">{errors.featured}</p>}
              {saved && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--a-ink2)]">
                  <Badge tone={saved.status === 'published' ? 'green' : saved.status === 'coming_soon' ? 'blue' : 'amber'}>Currently {STATUS_LABEL[saved.status].toLowerCase()}</Badge>
                  <span>{saved.viewCount} views</span>
                </div>
              )}
            </div>
          </Card>

          {saved?.sourceDocument && (
            <Card aria-labelledby="source-h">
              <h2 id="source-h" className="mb-1 text-base font-semibold">
                Source PDF
              </h2>
              <p className="text-sm text-[var(--a-ink)]">
                Made from “{saved.sourceDocument.name}” ({fmtBytes(saved.sourceDocument.bytes)}).
              </p>
              {saved.sourceDocument.needsReview && <p className="mt-1 text-xs text-[var(--a-warn)]">Some details were uncertain when it was read. Check them above.</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {saved.sourceDocument.hasSource ? (
                  <>
                    <a href={assetUrl(`/api/v1/admin/documents/${saved.sourceDocument.id}/file`)!} className="rounded-full border border-[var(--a-line)] px-4 py-2 text-sm font-medium hover:bg-[var(--a-sunk-soft)]">
                      Download PDF
                    </a>
                    {can('books:create') && (
                      <Button
                        variant="ghost"
                        className="text-[var(--a-bad)]"
                        onClick={async () => {
                          try {
                            await api('DELETE', `/documents/${saved.sourceDocument!.id}?mode=file`);
                            toast('The stored PDF was deleted. The book is unchanged.');
                            book.reload();
                          } catch (err) {
                            toast(err instanceof ApiError ? err.message : 'Could not delete the file.', 'error');
                          }
                        }}
                      >
                        Delete stored PDF
                      </Button>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-[var(--a-ink2)]">The stored PDF was deleted.</p>
                )}
              </div>
            </Card>
          )}

          <Card aria-labelledby="cover">
            <h2 id="cover" className="mb-4 text-base font-semibold">
              Cover image
            </h2>
            {res && (
              <p className="-mt-2 mb-3 flex flex-wrap items-center gap-1.5 text-xs">
                {res.cover ? (
                  <>
                    <Badge tone="blue">{res.cover.source === 'pdf' ? 'Auto-detected' : 'Generated'}</Badge>
                    <span className="text-[var(--a-ink2)]">{res.cover.reason} Replace it below if you prefer another.</span>
                  </>
                ) : (
                  <Badge tone="amber">No cover was made: upload one</Badge>
                )}
              </p>
            )}
            <Field label="Upload or replace the cover" error={errors.coverMediaId} hint="JPEG, PNG, WebP or AVIF, up to 5 MB, at least 200×200. Converted to WebP; metadata is removed.">
              {({ id: fid, describedBy }) => (
                <>
                  <div className="mb-3 grid aspect-[3/4] w-40 place-items-center overflow-hidden rounded-xl bg-[var(--a-sunk)]">
                    {coverPreview ? <img src={coverPreview} alt={`Cover of ${form.title || 'this book'}`} className="h-full w-full object-cover" /> : <span className="px-3 text-center text-xs text-[var(--a-ink2)]">No cover yet</span>}
                  </div>
                  <input id={fid} aria-describedby={describedBy} type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={onCover} disabled={!editable('coverMediaId') || !can('media:upload') || uploading} className="block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-[var(--a-jade)] file:px-4 file:py-2 file:text-sm file:font-medium file:text-[#0e3a2e]" />
                  {uploading && (
                    <p role="status" className="mt-2 text-xs text-[var(--a-ink2)]">
                      Uploading…
                    </p>
                  )}
                  {form.coverMediaId && editable('coverMediaId') && (
                    <Button
                      variant="ghost"
                      className="mt-2 px-0"
                      onClick={() => {
                        set('coverMediaId', null);
                        setCoverPreview(null);
                      }}
                    >
                      Remove cover
                    </Button>
                  )}
                </>
              )}
            </Field>
          </Card>

          {isNew ? (
            <div className="sticky bottom-4 grid gap-2 rounded-2xl bg-[var(--a-sunk-soft)]/90 p-2 backdrop-blur">
              <Button type="submit" loading={busy} disabled={uploading || !form.title.trim() || (Boolean(docId) && !res)}>
                Save as draft
              </Button>
              <Button variant="secondary" disabled={busy || uploading || !form.title.trim() || (Boolean(docId) && !res)} onClick={() => save('preview')}>
                Save and preview
              </Button>
              {can('books:update') && (
                <Button variant="secondary" disabled={busy || uploading || !form.title.trim() || (Boolean(docId) && !res)} onClick={() => setConfirmPublish(true)}>
                  Publish…
                </Button>
              )}
              <Button variant="ghost" onClick={() => navigate(docId ? '/admin/books/upload' : '/admin/books')}>
                Cancel
              </Button>
            </div>
          ) : (
            <div className="sticky bottom-4 flex gap-2 rounded-2xl bg-[var(--a-sunk-soft)]/90 p-2 backdrop-blur">
              <Button type="submit" loading={busy} disabled={trashed || !dirty || uploading} className="flex-1">
                Save changes
              </Button>
              <Button variant="secondary" onClick={() => navigate('/admin/books')}>
                {dirty ? 'Discard' : 'Close'}
              </Button>
            </div>
          )}
          {!isNew && dirty && <p className="text-xs text-[var(--a-ink2)]">The preview shows saved changes. Save first to see these.</p>}
        </div>
      </form>

      <ConfirmDialog open={confirmPublish} title="Publish this book?" confirmLabel="Publish now" busy={busy} onConfirm={() => (setConfirmPublish(false), void save('publish'))} onClose={() => setConfirmPublish(false)}>
        <p>“{form.title}” becomes visible on the public site straight away.</p>
        {res && (() => {
          const formKey = (k: string) => (k === 'category' ? 'categoryId' : k === 'authors' ? 'authorIds' : k);
          const unreviewed = [...new Set([...res.missing, ...res.lowConfidence])].filter((k) => !touched.has(formKey(k)));
          return unreviewed.length ? <p className="mt-2 text-[var(--a-warn)]">These were not found or are uncertain, and you haven't changed them: <strong>{unreviewed.join(', ')}</strong>. Publish anyway, or cancel and review them first.</p> : null;
        })()}
      </ConfirmDialog>
    </>
  );
}
