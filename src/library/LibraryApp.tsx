import { useEffect, useState, type FormEvent } from 'react';
import { Link, navigate, useLocation } from '../lib/router';
import { fetchBookFacets, type BookFacets } from '../lib/engageApi';
import { CollectionPage, CollectionsIndexPage, MyCollectionsPage } from './CollectionsPages';
import { SuggestBox } from './engage';
import { fetchBook, fetchBooks, fetchCategories, fetchFeatured, fetchTags, NotFoundError } from './api';
import { BookDetailView } from './BookDetailView';
import { BookGrid, Breadcrumbs, FORMAT_LABEL, LEVEL_LABEL, LibraryLayout, Pagination } from './components';
import { breadcrumbJsonLd, bookJsonLd, clip, useSeo } from './seo';
import type { Facet, Listing, PublicBook } from './types';

type Load<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'notfound' } | { status: 'error'; message: string };

function useData<T>(load: () => Promise<T>, deps: unknown[]): Load<T> {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    load()
      .then((data) => live && setState({ status: 'ready', data }))
      .catch((err) => live && setState(err instanceof NotFoundError ? { status: 'notfound' } : { status: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export default function LibraryApp() {
  const { path } = useLocation();
  const book = path.match(/^\/books\/([a-z0-9-]+)$/);
  const taxonomy = path.match(/^\/library\/(category|author|tag)\/([a-z0-9-]+)$/);
  const collection = path.match(/^\/collections\/([a-z0-9-]+)$/);
  return (
    <LibraryLayout>
      {path === '/collections' ? <CollectionsIndexPage /> : path === '/collections/mine' ? <MyCollectionsPage /> : collection ? <CollectionPage key={collection[1]} slug={collection[1]!} /> : book ? <BookPage key={book[1]} slug={book[1]!} /> : taxonomy ? <LibraryPage key={path} kind={taxonomy[1] as 'category' | 'author' | 'tag'} slug={taxonomy[2]} /> : <LibraryPage key={path} />}
    </LibraryLayout>
  );
}

const SORTS: Array<[string, string]> = [
  ['relevance', 'Best match'],
  ['newest', 'Newest'],
  ['popular', 'Most popular'],
  ['title', 'Title A–Z'],
  ['author', 'Author A–Z'],
];

function LibraryPage({ kind, slug }: { kind?: 'category' | 'author' | 'tag'; slug?: string }) {
  const { path, search } = useLocation();
  const q = search.get('q') ?? '';
  const sort = search.get('sort') ?? (q ? 'relevance' : 'newest');
  const page = Math.max(1, Number(search.get('page') ?? '1') || 1);
  const [draft, setDraft] = useState(q);
  useEffect(() => setDraft(q), [q]);
  const format = search.get('format') ?? '';
  const level = search.get('level') ?? '';
  const language = search.get('language') ?? '';
  const pagesBand = search.get('pages') ?? '';
  const [minPages, maxPages] = pagesBand ? (pagesBand.split('-').map((n) => (n === '' ? undefined : Number(n))) as [number | undefined, number | undefined]) : [undefined, undefined];
  const filtered = Boolean(format || level || language || pagesBand);
  const facets = useData<BookFacets>(() => fetchBookFacets(), []);

  const listing = useData<Listing>(() => fetchBooks({ q, sort: sort === 'relevance' ? undefined : sort, page, pageSize: 20, format, level, language, minPages, maxPages, ...(kind ? { [kind]: slug } : {}) }), [q, sort, page, kind, slug, format, level, language, pagesBand]);
  const categories = useData(() => fetchCategories(), []);
  const tags = useData(() => fetchTags(), []);
  const featured = useData(() => fetchFeatured(), []);

  const ctx = listing.status === 'ready' ? listing.data.context : null;
  const heading = q ? `Results for “${q}”` : ctx ? (ctx.type === 'tag' ? `#${ctx.name}` : ctx.type === 'author' ? ctx.name : ctx.name) : 'The library';
  const intro = ctx?.type === 'author' ? (ctx.description ?? 'Every book by this author in the library.') : ctx?.description ?? (q ? undefined : 'Browse every title in the OpenShelves library: search by title, author or ISBN, or explore by category.');
  const base = ctx && !q ? path : '/library';
  const href = (p: number) => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (sort !== (q ? 'relevance' : 'newest')) next.set('sort', sort);
    for (const [k, v] of [['format', format], ['level', level], ['language', language], ['pages', pagesBand]]) if (v) next.set(k, v);
    if (p > 1) next.set('page', String(p));
    return `${path}${next.size ? `?${next}` : ''}`;
  };

  useSeo({
    title: q ? `Search: ${q} · OpenShelves library` : ctx ? `${ctx.type === 'author' ? `Books by ${ctx.name}` : ctx.type === 'tag' ? `#${ctx.name} books` : `${ctx.name} books`}${page > 1 ? ` (page ${page})` : ''} · OpenShelves` : `Browse the library${page > 1 ? ` (page ${page})` : ''} · OpenShelves`,
    description: clip(intro ?? 'Search and browse the OpenShelves library of curated books.'),
    path: `${base}${page > 1 ? `?page=${page}` : ''}`,
    noindex: Boolean(q) || filtered || sort !== 'newest',
    jsonLd: ctx ? breadcrumbJsonLd([{ name: 'Library', path: '/library' }, { name: ctx.name, path }]) : null,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    if (draft.trim()) next.set('q', draft.trim());
    if (sort !== 'newest' && sort !== 'relevance') next.set('sort', sort);
    for (const [k, v] of [['format', format], ['level', level], ['language', language], ['pages', pagesBand]]) if (v) next.set(k, v);
    navigate(`${path.startsWith('/library') && !kind ? path : '/library'}${next.size ? `?${next}` : ''}`);
  };
  const setSort = (value: string) => {
    const next = new URLSearchParams(search);
    if (value === (q ? 'relevance' : 'newest')) next.delete('sort');
    else next.set('sort', value);
    next.delete('page');
    navigate(`${path}${next.size ? `?${next}` : ''}`, { replace: true });
  };

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(search);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    navigate(`${path}${next.size ? `?${next}` : ''}`, { replace: true });
  };
  const clearFilters = () => {
    const next = new URLSearchParams(search);
    for (const k of ['format', 'level', 'language', 'pages', 'page']) next.delete(k);
    navigate(`${path}${next.size ? `?${next}` : ''}`, { replace: true });
  };
  const showFeatured = !kind && !q && !filtered && page === 1 && featured.status === 'ready' && featured.data.items.length > 0;

  return (
    <>
      {(kind || q) && <Breadcrumbs items={[{ name: 'Library', to: '/library' }, { name: q ? 'Search' : (ctx?.name ?? '…') }]} />}
      <header className="mb-8">
        <h1 className="text-4xl font-medium leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl">{heading}</h1>
        {intro && <p className="mt-3 max-w-2xl text-[17px] text-[#3a3a3c]">{intro}</p>}
      </header>

      <form role="search" onSubmit={submit} className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="flex-1">
          <SuggestBox id="lib-search" scope="books" label="Search the library" value={draft} onChange={setDraft} placeholder="Search by title, author, ISBN, category or tag" />
        </div>
        <button type="submit" className="rounded-full bg-[#1c4238] px-6 py-3 text-[15px] font-medium text-white hover:bg-[#12302a]">
          Search
        </button>
        <div>
          <label htmlFor="lib-sort" className="sr-only">
            Sort by
          </label>
          <select id="lib-sort" value={sort} onChange={(e) => setSort(e.target.value)} className="w-full rounded-full border border-[#d2d2d7] bg-white px-4 py-3 text-[15px]">
            {SORTS.filter(([v]) => v !== 'relevance' || q).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </form>

      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Filters">
        {([
          ['lib-f-format', 'Any format', 'format', format, (facets.status === 'ready' ? facets.data.formats : []).map((f) => [f, FORMAT_LABEL[f]] as [string, string])],
          ['lib-f-level', 'Any reading level', 'level', level, (facets.status === 'ready' ? facets.data.levels : []).map((l) => [l, LEVEL_LABEL[l]] as [string, string])],
          ['lib-f-lang', 'Any language', 'language', language, (facets.status === 'ready' ? facets.data.languages : []).map((l) => [l, l] as [string, string])],
          ['lib-f-pages', 'Any length', 'pages', pagesBand, [['-200', 'Short: up to 200 pages'], ['200-400', 'Medium: 200 to 400'], ['400-', 'Long: 400+ pages']] as Array<[string, string]>],
        ] as const).map(([id, label, key, val, options]) => (
          <div key={id}>
            <label htmlFor={id} className="sr-only">
              {label}
            </label>
            <select id={id} value={val} onChange={(e) => setFilter(key, e.target.value)} className="w-full rounded-full border border-[#d2d2d7] bg-white px-4 py-2.5 text-sm">
              <option value="">{label}</option>
              {options.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      {filtered && (
        <p className="-mt-3 mb-6 text-sm">
          <button type="button" className="cursor-pointer text-[#0a58ca] underline" onClick={() => clearFilters()}>
            Clear filters
          </button>
        </p>
      )}

      {categories.status === 'ready' && categories.data.items.length > 0 && !kind && (
        <nav aria-label="Categories" className="mb-8 flex flex-wrap gap-2">
          {categories.data.items.map((c: Facet & { parent?: { name: string } | null }) => (
            <Link key={c.slug} to={`/library/category/${c.slug}`} className="rounded-full border border-[#d2d2d7] bg-white px-4 py-2 text-sm font-medium hover:bg-[#1c4238] hover:text-white">
              {c.parent ? `${c.parent.name} › ${c.name}` : c.name} <span className="text-[#6e6e73]">{c.books}</span>
            </Link>
          ))}
        </nav>
      )}

      {showFeatured && (
        <section aria-labelledby="featured" className="mb-14">
          <h2 id="featured" className="mb-5 text-2xl font-medium tracking-tight">
            Featured
          </h2>
          <BookGrid books={(featured as { status: 'ready'; data: { items: PublicBook[] } }).data.items.slice(0, 5)} />
        </section>
      )}

      <section aria-labelledby="all-books" aria-busy={listing.status === 'loading'}>
        <div className="mb-5 flex items-baseline justify-between">
          <h2 id="all-books" className="text-2xl font-medium tracking-tight">
            {showFeatured ? 'All books' : 'Books'}
          </h2>
          {listing.status === 'ready' && (
            <p role="status" className="text-sm text-[#6e6e73]">
              {listing.data.total} {listing.data.total === 1 ? 'book' : 'books'}
            </p>
          )}
        </div>
        {listing.status === 'loading' && <p className="py-16 text-center text-[#6e6e73]">Loading books…</p>}
        {listing.status === 'error' && (
          <p role="alert" className="rounded-2xl bg-white p-8 text-center text-[#8c1d18]">
            {listing.message}
          </p>
        )}
        {listing.status === 'notfound' && (
          <div className="rounded-2xl bg-white p-10 text-center">
            <h2 className="text-xl font-semibold">We couldn’t find that</h2>
            <p className="mt-2 text-[#6e6e73]">
              <Link to="/library" className="underline">
                Back to the library
              </Link>
            </p>
          </div>
        )}
        {listing.status === 'ready' && listing.data.items.length === 0 && (
          <div className="rounded-2xl bg-white p-10 text-center">
            <h2 className="text-xl font-semibold">No books found</h2>
            <p className="mt-2 text-[#6e6e73]">Try a different search, or browse a category above.</p>
          </div>
        )}
        {listing.status === 'ready' && listing.data.items.length > 0 && (
          <>
            <BookGrid books={listing.data.items} />
            <Pagination page={listing.data.page} pages={listing.data.pages} href={href} />
          </>
        )}
      </section>

      {!kind && tags.status === 'ready' && tags.data.items.length > 0 && (
        <section aria-labelledby="tags" className="mt-16">
          <h2 id="tags" className="mb-4 text-xl font-medium tracking-tight">
            Popular tags
          </h2>
          <ul className="flex flex-wrap gap-2">
            {tags.data.items.slice(0, 24).map((t) => (
              <li key={t.slug}>
                <Link to={`/library/tag/${t.slug}`} className="rounded-full border border-[#d2d2d7] bg-white px-3 py-1.5 text-sm hover:bg-[#f5f5f7]">
                  #{t.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function BookPage({ slug }: { slug: string }) {
  const state = useData(() => fetchBook(slug), [slug]);
  const book = state.status === 'ready' ? state.data.book : null;
  useSeo(
    book
      ? {
          title: book.metaTitle || `${book.title}${book.authors.length ? ` by ${book.authors.map((a) => a.name).join(', ')}` : ''} · OpenShelves`,
          description: clip(book.metaDescription || book.shortDescription || book.description),
          image: book.coverUrl,
          type: 'book',
          path: `/books/${book.slug}`,
          jsonLd: [bookJsonLd(book), breadcrumbJsonLd([{ name: 'Library', path: '/library' }, ...(book.category ? [{ name: book.category.name, path: `/library/category/${book.category.slug}` }] : []), { name: book.title, path: `/books/${book.slug}` }])],
        }
      : { title: state.status === 'notfound' ? 'Book not found · OpenShelves' : 'Loading… · OpenShelves', noindex: true, description: 'This book could not be found.' },
  );

  if (state.status === 'loading') return <p className="py-24 text-center text-[#6e6e73]">Loading…</p>;
  if (state.status === 'error')
    return (
      <p role="alert" className="rounded-2xl bg-white p-8 text-center text-[#8c1d18]">
        {state.message}
      </p>
    );
  if (state.status === 'notfound')
    return (
      <div className="rounded-2xl bg-white p-12 text-center">
        <h1 className="text-3xl font-medium tracking-tight">This book isn’t available</h1>
        <p className="mt-3 text-[#6e6e73]">It may have been moved or removed.</p>
        <p className="mt-6">
          <Link to="/library" className="rounded-full bg-[#1c4238] px-6 py-3 text-[15px] font-medium text-white">
            Browse the library
          </Link>
        </p>
      </div>
    );
  return (
    <>
      <Breadcrumbs items={[{ name: 'Library', to: '/library' }, ...(state.data.book.category ? [{ name: state.data.book.category.name, to: `/library/category/${state.data.book.category.slug}` }] : []), { name: state.data.book.title }]} />
      <BookDetailView book={state.data.book} related={state.data.related} />
    </>
  );
}
