import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ApiError, api, assetUrl, get, patch, post, type Author, type Book, type BookStatus, type Category, type MediaItem, type Permission } from '../api';
import { useAuth } from '../auth';
import { Link, navigate } from '../router';
import { Badge, Button, Card, ErrorNotice, Field, Loading, PageHeader, SelectInput, TextArea, TextInput, formatDateTime, useLoad, useToast } from '../ui';

interface FormState {
  title: string;
  isbn: string;
  description: string;
  pages: string;
  publishedYear: string;
  language: string;
  rating: string;
  categoryId: string;
  authorIds: string[];
  coverMediaId: string | null;
  status: BookStatus;
  featured: boolean;
}

const EMPTY: FormState = {
  title: '',
  isbn: '',
  description: '',
  pages: '',
  publishedYear: '',
  language: 'English',
  rating: '',
  categoryId: '',
  authorIds: [],
  coverMediaId: null,
  status: 'draft',
  featured: false,
};

const fromBook = (b: Book): FormState => ({
  title: b.title,
  isbn: b.isbn ?? '',
  description: b.description ?? '',
  pages: b.pages?.toString() ?? '',
  publishedYear: b.publishedYear?.toString() ?? '',
  language: b.language,
  rating: b.rating?.toString() ?? '',
  categoryId: b.categoryId ?? '',
  authorIds: b.authors.map((a) => a.id),
  coverMediaId: b.coverMediaId,
  status: b.status,
  featured: b.featured,
});

const num = (v: string) => (v.trim() === '' ? null : Number(v));

/** form state → the API's field values */
const toPayload = (f: FormState) => ({
  title: f.title.trim(),
  isbn: f.isbn.trim() || null,
  description: f.description.trim() || null,
  pages: num(f.pages),
  publishedYear: num(f.publishedYear),
  language: f.language.trim(),
  rating: num(f.rating),
  categoryId: f.categoryId || null,
  authorIds: f.authorIds,
  coverMediaId: f.coverMediaId,
  status: f.status,
  featured: f.featured,
});

/** which permission lets a role edit each field (mirrors the server, which enforces it) */
const FIELD_PERMISSION: Record<keyof ReturnType<typeof toPayload>, Permission> = {
  title: 'books:update',
  isbn: 'books:update',
  description: 'books:edit_content',
  pages: 'books:update',
  publishedYear: 'books:update',
  language: 'books:update',
  rating: 'books:update',
  categoryId: 'books:update',
  authorIds: 'books:update',
  coverMediaId: 'books:edit_content',
  status: 'books:update',
  featured: 'books:feature',
};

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
  const fileRef = useRef<HTMLInputElement>(null);

  const book = useLoad(() => (id ? get<Book>(`/books/${id}`) : Promise.resolve(null)), [id]);
  const categories = useLoad(() => get<{ items: Category[] }>('/categories'), []);
  const authors = useLoad(() => get<{ items: Author[] }>('/authors'), []);
  const [extraAuthors, setExtraAuthors] = useState<Author[]>([]);

  useEffect(() => {
    document.title = `${isNew ? 'Add book' : 'Edit book'} · BookNest Admin`;
  }, [isNew]);

  useEffect(() => {
    if (book.data) {
      setSaved(book.data);
      setForm(fromBook(book.data));
      setCoverPreview(assetUrl(book.data.thumbUrl));
    }
  }, [book.data]);

  const editable = (k: keyof ReturnType<typeof toPayload>) => can(FIELD_PERMISSION[k]);
  const allAuthors = useMemo(() => [...(authors.data?.items ?? []), ...extraAuthors].sort((a, b) => a.name.localeCompare(b.name)), [authors.data, extraAuthors]);
  const visibleAuthors = allAuthors.filter((a) => a.name.toLowerCase().includes(authorFilter.toLowerCase()) || form.authorIds.includes(a.id));

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const original = useMemo(() => (saved ? toPayload(fromBook(saved)) : null), [saved]);
  const dirty = isNew ? form.title.trim() !== '' : original !== null && JSON.stringify(toPayload(form)) !== JSON.stringify(original);

  // warn before leaving with unsaved edits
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

  async function addAuthor() {
    const name = newAuthor.trim();
    if (!name) return;
    try {
      const a = await post<Author>('/authors', { name });
      setExtraAuthors((x) => [...x, a]);
      set('authorIds', [...form.authorIds, a.id]);
      setNewAuthor('');
    } catch (err) {
      setErrors((x) => ({ ...x, newAuthor: err instanceof ApiError ? err.message : 'Could not add the author.' }));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError('');
    try {
      const payload = toPayload(form);
      if (isNew) {
        const created = await post<Book>('/books', payload);
        toast(`Added “${created.title}”.`);
        setSaved(created);
        navigate(`/admin/books/${created.id}`, { replace: true });
      } else {
        // send only what changed, so a role is never refused for a field it did not touch
        const changes = Object.fromEntries(Object.entries(payload).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(original?.[k as keyof typeof payload])));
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

  if (book.error) return <ErrorNotice error={book.error} onRetry={book.reload} />;
  if (!isNew && !saved) return <Loading />;

  const readOnlyNote = !isNew && !can('books:update');

  return (
    <>
      <PageHeader
        title={isNew ? 'Add a book' : (saved?.title ?? 'Edit book')}
        description={isNew ? 'Fill in the details. New books start as drafts.' : saved ? `Last edited ${formatDateTime(saved.updatedAt)}${saved.updatedByName ? ` by ${saved.updatedByName}` : ''}` : undefined}
        actions={
          <Link to="/admin/books" className="text-sm text-[#0a58ca] underline">
            Back to books
          </Link>
        }
      />
      {readOnlyNote && (
        <p className="mb-4 rounded-xl bg-[#dbe8fb] px-4 py-3 text-sm text-[#0b3d91]" role="note">
          Your role can edit the description, cover and featured setting. Other fields are read-only.
        </p>
      )}
      {formError && (
        <div role="alert" className="mb-4 rounded-xl border border-[#f1b8b4] bg-[#fdf0ef] px-4 py-3 text-sm text-[#8c1d18]">
          {formError}
        </div>
      )}

      <form onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card aria-labelledby="details">
            <h2 id="details" className="mb-4 text-base font-semibold">
              Details
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput className="sm:col-span-2" label="Title" required value={form.title} onChange={(e) => set('title', e.target.value)} error={errors.title} disabled={!editable('title')} maxLength={255} />
              <TextInput label="ISBN" value={form.isbn} onChange={(e) => set('isbn', e.target.value)} error={errors.isbn} disabled={!editable('isbn')} hint="10 or 13 digits" inputMode="text" />
              <TextInput label="Language" required value={form.language} onChange={(e) => set('language', e.target.value)} error={errors.language} disabled={!editable('language')} />
              <TextInput label="Pages" type="number" min={1} value={form.pages} onChange={(e) => set('pages', e.target.value)} error={errors.pages} disabled={!editable('pages')} />
              <TextInput label="Year published" type="number" value={form.publishedYear} onChange={(e) => set('publishedYear', e.target.value)} error={errors.publishedYear} disabled={!editable('publishedYear')} />
              <TextInput label="Rating (0–5)" type="number" step="0.1" min={0} max={5} value={form.rating} onChange={(e) => set('rating', e.target.value)} error={errors.rating} disabled={!editable('rating')} />
              <SelectInput label="Category" value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)} error={errors.categoryId} disabled={!editable('categoryId')}>
                <option value="">No category</option>
                {categories.data?.items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </SelectInput>
              <TextArea className="sm:col-span-2" label="Description" value={form.description ?? ''} onChange={(e) => set('description', e.target.value)} error={errors.description} disabled={!editable('description')} maxLength={5000} hint="Shown on the book's page. Up to 5,000 characters." />
            </div>
          </Card>

          <Card aria-labelledby="authors-heading">
            <h2 id="authors-heading" className="mb-1 text-base font-semibold">
              Authors
            </h2>
            <p className="mb-3 text-xs text-[#6e6e73]">Tick everyone credited on this book.</p>
            {errors.authorIds && <p className="mb-2 text-xs font-medium text-[#b3261e]">{errors.authorIds}</p>}
            <TextInput label="Find an author" type="search" value={authorFilter} onChange={(e) => setAuthorFilter(e.target.value)} disabled={!editable('authorIds')} />
            <fieldset className="mt-3 max-h-56 overflow-y-auto rounded-xl border border-[#e5e5ea] p-2" disabled={!editable('authorIds')}>
              <legend className="sr-only">Authors</legend>
              {visibleAuthors.length === 0 && <p className="p-2 text-sm text-[#6e6e73]">No authors found.</p>}
              {visibleAuthors.map((a) => (
                <label key={a.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-[#f5f5f7]">
                  <input type="checkbox" className="h-4 w-4" checked={form.authorIds.includes(a.id)} onChange={(e) => set('authorIds', e.target.checked ? [...form.authorIds, a.id] : form.authorIds.filter((x) => x !== a.id))} />
                  {a.name}
                </label>
              ))}
            </fieldset>
            {can('taxonomy:manage') && editable('authorIds') && (
              <div className="mt-3 flex items-end gap-2">
                <TextInput className="flex-1" label="Add a new author" value={newAuthor} onChange={(e) => setNewAuthor(e.target.value)} error={errors.newAuthor} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addAuthor())} />
                <Button variant="secondary" onClick={addAuthor} disabled={!newAuthor.trim()}>
                  Add
                </Button>
              </div>
            )}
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
                <option value="archived">Archived: hidden, kept for records</option>
              </SelectInput>
              <label className="flex cursor-pointer items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4" checked={form.featured} onChange={(e) => set('featured', e.target.checked)} disabled={!editable('featured')} />
                <span>
                  <span className="font-medium">Featured</span>
                  <span className="block text-xs text-[#6e6e73]">Highlight this book on the site.</span>
                </span>
              </label>
              {errors.featured && <p className="text-xs font-medium text-[#b3261e]">{errors.featured}</p>}
              {saved && <Badge tone={saved.status === 'published' ? 'green' : 'amber'}>Currently {saved.status}</Badge>}
            </div>
          </Card>

          <Card aria-labelledby="cover">
            <h2 id="cover" className="mb-4 text-base font-semibold">
              Cover image
            </h2>
            <Field label="Upload a cover" error={errors.coverMediaId} hint="JPEG, PNG, WebP or AVIF, up to 5 MB, at least 200×200. Converted to WebP; metadata is removed.">
              {({ id: fid, describedBy }) => (
                <>
                  <div className="mb-3 grid aspect-[3/4] w-40 place-items-center overflow-hidden rounded-xl bg-[#ededf0]">
                    {coverPreview ? <img src={coverPreview} alt={`Cover of ${form.title || 'this book'}`} className="h-full w-full object-cover" /> : <span className="px-3 text-center text-xs text-[#6e6e73]">No cover yet</span>}
                  </div>
                  <input ref={fileRef} id={fid} aria-describedby={describedBy} type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={onCover} disabled={!editable('coverMediaId') || !can('media:upload') || uploading} className="block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-[#1d1d1f] file:px-4 file:py-2 file:text-sm file:font-medium file:text-white" />
                  {uploading && (
                    <p role="status" className="mt-2 text-xs text-[#6e6e73]">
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

          <div className="flex gap-2">
            <Button type="submit" loading={busy} disabled={(!dirty && !isNew) || uploading} className="flex-1">
              {isNew ? 'Create book' : 'Save changes'}
            </Button>
            <Button variant="secondary" onClick={() => navigate('/admin/books')}>
              {dirty ? 'Discard' : 'Close'}
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}
