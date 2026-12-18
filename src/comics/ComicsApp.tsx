import { Suspense, lazy, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { assetUrl } from '../lib/apiOrigin';
import { Link, navigate, useLocation } from '../lib/router';
import { Breadcrumbs, LibraryLayout, Pagination } from '../library/components';
import { AddToCollection } from '../library/CollectionsPages';
import { NotifyForm, ReviewsSection, SuggestBox } from '../library/engage';
import {
  ApiFail,
  ROLE_LABEL,
  fetchComic,
  fetchCreator,
  fetchFilters,
  fetchListing,
  fetchSeries,
  issueLabel,
  loadAccount,
  monthName,
  register,
  signIn,
  signOut,
  useReader,
  type ComicCard,
  type ComicDetail,
  type CreditRole,
  type Filters,
  type Listing,
} from './api';
import { localProgress } from './readerState';
import { breadcrumbJsonLd, clip, comicJsonLd, comicMeta, useSeo } from './seo';

const ComicReader = lazy(() => import('./ComicReader'));

type Load<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'notfound' } | { status: 'error'; message: string };

function useData<T>(load: () => Promise<T>, deps: unknown[]): Load<T> {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    load()
      .then((data) => live && setState({ status: 'ready', data }))
      .catch((err) => live && setState(err instanceof ApiFail && err.status === 404 ? { status: 'notfound' } : { status: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export default function ComicsApp() {
  const { path } = useLocation();
  useEffect(() => {
    loadAccount().catch(() => undefined);
  }, []);

  const reader = path.match(/^\/comics\/([a-z0-9-]+)\/read$/);
  if (reader)
    return (
      <Suspense fallback={<div role="status" className="fixed inset-0 grid place-items-center bg-[#17171b] text-sm text-white/70">Opening the reader…</div>}>
        <ComicReader key={reader[1]} slug={reader[1]!} />
      </Suspense>
    );

  const series = path.match(/^\/comics\/series\/([a-z0-9-]+)$/);
  const creator = path.match(/^\/comics\/creator\/([a-z0-9-]+)$/);
  const facet = path.match(/^\/comics\/(genre|tag)\/([a-z0-9-]+)$/);
  const detail = path.match(/^\/comics\/([a-z0-9-]+)$/);
  return (
    <LibraryLayout>
      {path === '/account/sign-in' ? (
        <SignInPage />
      ) : series ? (
        <SeriesPage key={path} slug={series[1]!} />
      ) : creator ? (
        <CreatorPage key={path} slug={creator[1]!} />
      ) : facet ? (
        <CatalogPage key={path} facet={{ kind: facet[1] as 'genre' | 'tag', slug: facet[2]! }} />
      ) : path === '/comics' ? (
        <CatalogPage key={path} />
      ) : detail ? (
        <DetailPage key={path} slug={detail[1]!} />
      ) : (
        <NotFound />
      )}
    </LibraryLayout>
  );
}

const NotFound = () => (
  <div className="rounded-2xl bg-white p-12 text-center">
    <h1 className="text-3xl font-medium tracking-tight">That page isn’t here</h1>
    <p className="mt-6">
      <Link to="/comics" className="rounded-full bg-[#1c4238] px-6 py-3 text-[15px] font-medium text-white">
        Browse comics
      </Link>
    </p>
  </div>
);

const Status = ({ state, children }: { state: Load<unknown>; children: ReactNode }) => {
  if (state.status === 'loading') return <p className="py-24 text-center text-[#6e6e73]">Loading…</p>;
  if (state.status === 'error')
    return (
      <p role="alert" className="rounded-2xl bg-white p-8 text-center text-[#8c1d18]">
        {state.message}
      </p>
    );
  if (state.status === 'notfound') return <NotFound />;
  return <>{children}</>;
};

// ───────────────────────── cards ─────────────────────────

function ComicCover({ c, className = '' }: { c: Pick<ComicCard, 'title' | 'coverThumbUrl' | 'coverUrl'>; className?: string }) {
  const src = assetUrl(c.coverThumbUrl ?? c.coverUrl);
  return (
    <div className={`relative aspect-[2/3] overflow-hidden rounded-2xl bg-[#e9e6df] shadow-[0_14px_30px_rgba(0,0,0,0.12)] ${className}`}>
      {src ? <img src={src} alt={`Cover of ${c.title}`} loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <div className="grid h-full w-full place-items-center p-4 text-center text-lg font-semibold text-[#1c4238]/70">{c.title}</div>}
    </div>
  );
}

function Card({ c }: { c: ComicCard }) {
  return (
    <article className="group">
      <Link to={`/comics/${c.slug}`} className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0a58ca]">
        <div className="relative">
          <ComicCover c={c} className="transition-transform duration-300 group-hover:-translate-y-1" />
          <span className="absolute left-3 top-3 flex flex-wrap gap-1.5">
            {c.access === 'registered' && <span className="rounded-full bg-[#1c4238] px-2.5 py-1 text-[11px] font-medium text-white">Free account</span>}
            {c.readingDirection === 'rtl' && <span className="rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-medium text-[#1c4238] shadow-sm">Right to left</span>}
          </span>
        </div>
        <h3 className="mt-3 text-[15px] font-semibold leading-snug tracking-tight text-[#1c4238]">{c.title}</h3>
      </Link>
      {(c.series || c.issueNumber) && (
        <p className="mt-0.5 text-[13px] text-[#3a3a3c]">
          {c.series ? (
            <Link to={`/comics/series/${c.series.slug}`} className="hover:underline">
              {c.series.name}
            </Link>
          ) : null}
          {c.issueNumber ? `${c.series ? ' ' : 'Issue '}#${c.issueNumber}` : ''}
        </p>
      )}
      {c.writers.length > 0 && (
        <p className="mt-0.5 text-[13px] text-[#6e6e73]">
          {c.writers.map((w, i) => (
            <span key={w.slug}>
              {i > 0 && ', '}
              <Link to={`/comics/creator/${w.slug}`} className="hover:text-[#1c4238] hover:underline">
                {w.name}
              </Link>
            </span>
          ))}
        </p>
      )}
      <p className="mt-1 text-[12px] text-[#6e6e73]">{[c.publisher, c.publishedYear].filter(Boolean).join(' · ')}</p>
    </article>
  );
}

const Grid = ({ items }: { items: ComicCard[] }) => (
  <ul className="grid grid-cols-2 gap-x-4 gap-y-9 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
    {items.map((c) => (
      <li key={c.id}>
        <Card c={c} />
      </li>
    ))}
  </ul>
);

// ───────────────────────── the catalog ─────────────────────────

const SORTS: Array<[string, string]> = [
  ['newest', 'Newest'],
  ['relevance', 'Best match'],
  ['popular', 'Most read'],
  ['title', 'Title A–Z'],
  ['issue', 'Series and issue'],
];
const FILTER_KEYS = ['series', 'writer', 'artist', 'publisher', 'genre', 'direction', 'language', 'pages'] as const;

function CatalogPage({ facet }: { facet?: { kind: 'genre' | 'tag'; slug: string } }) {
  const { path, search } = useLocation();
  const q = search.get('q') ?? '';
  const sort = search.get('sort') ?? (q ? 'relevance' : 'newest');
  const page = Math.max(1, Number(search.get('page') ?? '1') || 1);
  const [draft, setDraft] = useState(q);
  useEffect(() => setDraft(q), [q]);
  const filterValues = Object.fromEntries(FILTER_KEYS.map((k) => [k, search.get(k) ?? ''])) as Record<(typeof FILTER_KEYS)[number], string>;
  const filtered = FILTER_KEYS.some((k) => filterValues[k]);

  const listing = useData<Listing>(
    () => {
      const { pages, ...rest } = filterValues;
      const [minPages, maxPages] = pages ? pages.split('-').map((n) => (n === '' ? undefined : Number(n))) : [undefined, undefined];
      return fetchListing({ q, sort: sort === 'relevance' ? undefined : sort, page, pageSize: 20, ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v || undefined])), minPages, maxPages, ...(facet ? { [facet.kind]: facet.slug } : {}) });
    },
    [q, sort, page, path, ...FILTER_KEYS.map((k) => filterValues[k])],
  );
  const filters = useData<Filters>(() => fetchFilters(), []);
  const ctx = listing.status === 'ready' ? listing.data.context : null;
  const heading = q ? `Results for “${q}”` : ctx && facet ? (facet.kind === 'tag' ? `#${ctx.name}` : `${ctx.name} comics`) : 'Comics';
  const intro = facet ? undefined : 'Read comics right here in a 3D book you can open and page through. Search by title, writer, artist or publisher.';

  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(search);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    if (next.get('sort') === 'newest' || next.get('sort') === (next.get('q') ? 'relevance' : '')) next.delete('sort');
    navigate(`${path}${next.size ? `?${next}` : ''}`, { replace: true });
  };
  const href = (p: number) => {
    const next = new URLSearchParams(search);
    if (p > 1) next.set('page', String(p));
    else next.delete('page');
    return `${path}${next.size ? `?${next}` : ''}`;
  };

  useSeo({
    title: q ? `Search: ${q} · OpenShelves comics` : ctx && facet ? `${facet.kind === 'tag' ? `#${ctx.name}` : ctx.name} comics${page > 1 ? ` (page ${page})` : ''} · OpenShelves` : `Read comics online${page > 1 ? ` (page ${page})` : ''} · OpenShelves`,
    description: clip(intro ?? `Comics tagged ${ctx?.name ?? ''} on OpenShelves.`),
    path: `${path}${page > 1 ? `?page=${page}` : ''}`,
    noindex: Boolean(q) || filtered || sort !== 'newest',
    jsonLd: ctx ? breadcrumbJsonLd([{ name: 'Comics', path: '/comics' }, { name: ctx.name, path }]) : null,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    go({ q: draft.trim() || null });
  };
  const select = (id: string, label: string, key: (typeof FILTER_KEYS)[number], options: Array<[string, string]>) => (
    <div>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <select id={id} value={filterValues[key]} onChange={(e) => go({ [key]: e.target.value || null })} className="w-full rounded-full border border-[#d2d2d7] bg-white px-4 py-2.5 text-sm">
        <option value="">{label}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
  const f = filters.status === 'ready' ? filters.data : null;
  const showFeatured = !facet && !q && !filtered && page === 1 && listing.status === 'ready' && listing.data.featured.length > 0;

  return (
    <>
      {(facet || q) && <Breadcrumbs items={[{ name: 'Comics', to: '/comics' }, { name: q ? 'Search' : (ctx?.name ?? '…') }]} />}
      <header className="mb-8">
        <h1 className="text-4xl font-medium leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl">{heading}</h1>
        {intro && <p className="mt-3 max-w-2xl text-[17px] text-[#3a3a3c]">{intro}</p>}
      </header>

      <form role="search" onSubmit={submit} className="mb-4 flex flex-col gap-3 sm:flex-row">
        <div className="flex-1">
          <SuggestBox id="comic-search" scope="comics" label="Search comics" value={draft} onChange={setDraft} placeholder="Search by title, series, writer, artist or publisher" />
        </div>
        <button type="submit" className="rounded-full bg-[#1c4238] px-6 py-3 text-[15px] font-medium text-white hover:bg-[#12302a]">
          Search
        </button>
      </form>
      <div className="mb-8 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label="Filters">
        {select('f-series', 'All series', 'series', f?.series.map((s) => [s.slug, `${s.name} (${s.count})`] as [string, string]) ?? [])}
        {select('f-writer', 'Any writer', 'writer', f?.writers.map((s) => [s.slug, s.name] as [string, string]) ?? [])}
        {select('f-artist', 'Any artist', 'artist', f?.artists.map((s) => [s.slug, s.name] as [string, string]) ?? [])}
        {select('f-publisher', 'Any publisher', 'publisher', f?.publishers.map((s) => [s.name, s.name] as [string, string]) ?? [])}
        {select('f-genre', 'Any genre', 'genre', f?.genres.map((s) => [s.slug, s.name] as [string, string]) ?? [])}
        {select('f-direction', 'Any direction', 'direction', [['ltr', 'Left to right'], ['rtl', 'Right to left (manga)']])}
        {select('f-language', 'Any language', 'language', f?.languages?.map((l) => [l, l] as [string, string]) ?? [])}
        {select('f-pages', 'Any length', 'pages', [['-24', 'Short: up to 24 pages'], ['25-60', 'Medium: 25 to 60'], ['61-', 'Long: 61+ pages']])}
        <div>
          <label htmlFor="comic-sort" className="sr-only">
            Sort by
          </label>
          <select id="comic-sort" value={sort} onChange={(e) => go({ sort: e.target.value })} className="w-full rounded-full border border-[#d2d2d7] bg-white px-4 py-2.5 text-sm">
            {SORTS.filter(([v]) => v !== 'relevance' || q).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </div>
      {filtered && (
        <p className="mb-6 text-sm">
          <button type="button" className="cursor-pointer text-[#0a58ca] underline" onClick={() => go(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])))}>
            Clear filters
          </button>
        </p>
      )}

      {showFeatured && listing.status === 'ready' && (
        <section aria-labelledby="featured-comics" className="mb-14">
          <h2 id="featured-comics" className="mb-5 text-2xl font-medium tracking-tight">
            Featured
          </h2>
          <Grid items={listing.data.featured.slice(0, 5)} />
        </section>
      )}

      <section aria-labelledby="all-comics" aria-busy={listing.status === 'loading'}>
        <div className="mb-5 flex items-baseline justify-between">
          <h2 id="all-comics" className="text-2xl font-medium tracking-tight">
            {showFeatured ? 'All comics' : 'Comics'}
          </h2>
          {listing.status === 'ready' && (
            <p role="status" className="text-sm text-[#6e6e73]">
              {listing.data.total} {listing.data.total === 1 ? 'comic' : 'comics'}
            </p>
          )}
        </div>
        <Status state={listing}>
          {listing.status === 'ready' && listing.data.items.length === 0 ? (
            <div className="rounded-2xl bg-white p-10 text-center">
              <h2 className="text-xl font-semibold">No comics found</h2>
              <p className="mt-2 text-[#6e6e73]">{q || filtered ? 'Try a different search or clear the filters.' : 'New comics are added here once they are published.'}</p>
            </div>
          ) : listing.status === 'ready' ? (
            <>
              <Grid items={listing.data.items} />
              <Pagination page={listing.data.page} pages={Math.max(1, Math.ceil(listing.data.total / listing.data.pageSize))} href={href} />
            </>
          ) : null}
        </Status>
      </section>
    </>
  );
}

// ───────────────────────── a series and a person ─────────────────────────

function SeriesPage({ slug }: { slug: string }) {
  const state = useData(() => fetchSeries(slug), [slug]);
  const s = state.status === 'ready' ? state.data.series : null;
  useSeo(
    s
      ? { title: `${s.name}: all ${s.issueCount} issues · OpenShelves comics`, description: clip(s.description || `Read every issue of ${s.name}, in order.`), path: `/comics/series/${s.slug}`, jsonLd: breadcrumbJsonLd([{ name: 'Comics', path: '/comics' }, { name: s.name, path: `/comics/series/${s.slug}` }]) }
      : { title: 'Series · OpenShelves comics', noindex: true },
  );
  return (
    <Status state={state}>
      {state.status === 'ready' && (
        <>
          <Breadcrumbs items={[{ name: 'Comics', to: '/comics' }, { name: state.data.series.name }]} />
          <header className="mb-8">
            <h1 className="text-4xl font-medium leading-[1.02] tracking-tight sm:text-5xl">{state.data.series.name}</h1>
            <p className="mt-3 max-w-2xl text-[17px] text-[#3a3a3c]">{state.data.series.description ?? `${state.data.series.issueCount} ${state.data.series.issueCount === 1 ? 'issue' : 'issues'}, in reading order.`}</p>
          </header>
          <div className="mb-8 max-w-xl">
            <NotifyForm target={{ seriesSlug: state.data.series.slug }} heading="Follow this series" blurb="We will email you once when a new issue is published." button="Follow" />
          </div>
          <Grid items={state.data.items} />
        </>
      )}
    </Status>
  );
}

function CreatorPage({ slug }: { slug: string }) {
  const state = useData(() => fetchCreator(slug), [slug]);
  const c = state.status === 'ready' ? state.data.creator : null;
  useSeo(
    c
      ? { title: `Comics by ${c.name} · OpenShelves`, description: clip(c.bio || `Every comic by ${c.name} on OpenShelves, as writer, artist and more.`), path: `/comics/creator/${c.slug}`, jsonLd: breadcrumbJsonLd([{ name: 'Comics', path: '/comics' }, { name: c.name, path: `/comics/creator/${c.slug}` }]) }
      : { title: 'Creator · OpenShelves comics', noindex: true },
  );
  return (
    <Status state={state}>
      {state.status === 'ready' && (
        <>
          <Breadcrumbs items={[{ name: 'Comics', to: '/comics' }, { name: state.data.creator.name }]} />
          <header className="mb-8">
            <h1 className="text-4xl font-medium leading-[1.02] tracking-tight sm:text-5xl">{state.data.creator.name}</h1>
            <p className="mt-3 max-w-2xl text-[17px] text-[#3a3a3c]">{state.data.creator.bio ?? `${state.data.items.length} ${state.data.items.length === 1 ? 'comic' : 'comics'} on OpenShelves.`}</p>
          </header>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-9 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {state.data.items.map((c) => (
              <li key={c.id}>
                <Card c={c} />
                <p className="mt-1 text-[12px] font-medium text-[#1c4238]">{[...new Set(c.roles)].map((r: CreditRole) => ROLE_LABEL[r]).join(', ')}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </Status>
  );
}

// ───────────────────────── one comic ─────────────────────────

const ROLE_ORDER: CreditRole[] = ['writer', 'artist', 'penciler', 'inker', 'colorist', 'letterer', 'cover_artist'];

function DetailPage({ slug }: { slug: string }) {
  const state = useData(() => fetchComic(slug), [slug]);
  const c = state.status === 'ready' ? state.data : null;
  const meta = c ? comicMeta(c) : null;
  useSeo(
    c && meta
      ? {
          title: c.preview ? `Preview: ${c.title} · OpenShelves` : meta.title,
          description: meta.description,
          image: c.coverUrl,
          type: 'book',
          path: `/comics/${c.slug}`,
          noindex: c.preview,
          jsonLd: [comicJsonLd(c), breadcrumbJsonLd([{ name: 'Comics', path: '/comics' }, ...(c.series ? [{ name: c.series.name, path: `/comics/series/${c.series.slug}` }] : []), { name: c.title, path: `/comics/${c.slug}` }])],
        }
      : { title: state.status === 'notfound' ? 'Comic not found · OpenShelves' : 'Loading… · OpenShelves', noindex: true, description: 'This comic could not be found.' },
  );
  return <Status state={state}>{c && <Detail c={c} />}</Status>;
}

function Detail({ c }: { c: ComicDetail }) {
  const { user } = useReader();
  const resume = (() => {
    try {
      return localProgress.get(window.localStorage, c.slug, c.pageCount);
    } catch {
      return null;
    }
  })();
  const date = [monthName(c.publishedMonth), c.publishedYear].filter(Boolean).join(' ');
  const readTo = `/comics/${c.slug}/read`;
  const facts: Array<[string, ReactNode]> = [
    ['Publisher', c.publisher ? <Link key="p" to={`/comics?publisher=${encodeURIComponent(c.publisher)}`} className="underline">{c.publisher}</Link> : null],
    ['Published', date || null],
    ['Genre', c.genre && c.genreSlug ? <Link key="g" to={`/comics/genre/${c.genreSlug}`} className="underline">{c.genre}</Link> : null],
    ['Language', c.language],
    ['Age rating', c.ageRating],
    ['Pages', c.pageCount ? String(c.pageCount) : null],
    ['Reads', c.readingDirection === 'rtl' ? 'Right to left (manga style)' : 'Left to right'],
  ];

  return (
    <>
      <Breadcrumbs items={[{ name: 'Comics', to: '/comics' }, ...(c.series ? [{ name: c.series.name, to: `/comics/series/${c.series.slug}` }] : []), { name: c.title }]} />
      {c.preview && (
        <p role="note" className="mb-6 rounded-2xl bg-[#fdf0d0] px-5 py-3 text-sm text-[#7a4a00]">
          Preview for staff: this comic is {c.status === 'published' ? 'not visible to the public' : `a ${c.status}`}. Visitors cannot see this page.
        </p>
      )}
      <div className="grid gap-10 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div>
          <ComicCover c={c} className="mx-auto max-w-sm lg:max-w-none" />
        </div>
        <div>
          {c.series && (
            <p className="text-sm font-medium uppercase tracking-wide text-[#6e6e73]">
              <Link to={`/comics/series/${c.series.slug}`} className="hover:underline">
                {c.series.name}
              </Link>
              {issueLabel(c) ? ` · ${issueLabel(c)}` : ''}
            </p>
          )}
          <h1 className="mt-1 text-4xl font-medium leading-[1.04] tracking-tight sm:text-5xl">{c.title}</h1>
          {c.storyArc && <p className="mt-2 text-[15px] text-[#6e6e73]">Story arc: {c.storyArc}</p>}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {c.canRead ? (
              <>
                <Link to={readTo} className="rounded-full bg-[#1c4238] px-8 py-3.5 text-base font-medium text-white hover:bg-[#12302a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a58ca]">
                  Read now
                </Link>
                {resume && (
                  <Link to={readTo} className="rounded-full border border-[#d2d2d7] bg-white px-6 py-3.5 text-base font-medium hover:bg-[#f5f5f7]">
                    Continue reading · page {resume}
                  </Link>
                )}
              </>
            ) : c.requiresLogin ? (
              <Link to={`/account/sign-in?next=${encodeURIComponent(readTo)}`} className="rounded-full bg-[#1c4238] px-8 py-3.5 text-base font-medium text-white hover:bg-[#12302a]">
                Sign in to read
              </Link>
            ) : (
              <span className="rounded-full bg-[#e9e6df] px-8 py-3.5 text-base text-[#6e6e73]">Not available to read yet</span>
            )}
          </div>
          {c.requiresLogin && !user && <p className="mt-2 text-sm text-[#6e6e73]">Reading this comic needs a free account.</p>}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <AddToCollection comicId={c.id} />
            {c.series && (
              <Link to={`/comics/series/${c.series.slug}`} className="rounded-full border border-[#1c4238]/20 bg-white px-5 py-3 text-[15px] font-medium hover:bg-[#f5f5f7]">
                Follow the series for new issues
              </Link>
            )}
          </div>

          {c.synopsis && (
            <section aria-labelledby="synopsis" className="mt-8">
              <h2 id="synopsis" className="text-xl font-medium tracking-tight">
                About this comic
              </h2>
              <p className="mt-2 max-w-2xl whitespace-pre-line text-[17px] leading-relaxed text-[#3a3a3c]">{c.synopsis}</p>
            </section>
          )}

          <section aria-labelledby="credits" className="mt-8">
            <h2 id="credits" className="text-xl font-medium tracking-tight">
              Credits
            </h2>
            <dl className="mt-3 grid max-w-2xl grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[15px]">
              {ROLE_ORDER.filter((r) => c.credits[r].length).map((r) => (
                <div key={r} className="contents">
                  <dt className="text-[#6e6e73]">{c.credits[r].length > 1 ? `${ROLE_LABEL[r]}s` : ROLE_LABEL[r]}</dt>
                  <dd>
                    {c.credits[r].map((p, i) => (
                      <span key={p.slug}>
                        {i > 0 && ', '}
                        <Link to={`/comics/creator/${p.slug}`} className="underline">
                          {p.name}
                        </Link>
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
              {facts.filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-[#6e6e73]">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          {c.characters.length > 0 && (
            <section aria-labelledby="characters" className="mt-8">
              <h2 id="characters" className="text-xl font-medium tracking-tight">
                Main characters
              </h2>
              <p className="mt-2 text-[15px] text-[#3a3a3c]">{c.characters.join(', ')}</p>
            </section>
          )}

          {c.tags.length > 0 && (
            <ul className="mt-8 flex flex-wrap gap-2" aria-label="Tags">
              {c.tags.map((t) => (
                <li key={t.slug}>
                  <Link to={`/comics/tag/${t.slug}`} className="rounded-full border border-[#d2d2d7] bg-white px-3 py-1.5 text-sm hover:bg-[#f5f5f7]">
                    #{t.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {c.copyrightHolder && <p className="mt-8 text-sm text-[#6e6e73]">© {[c.publishedYear, c.copyrightHolder].filter(Boolean).join(' ')}. Read here with permission.</p>}
        </div>
      </div>

      <ReviewsSection kind="comics" slug={c.slug} noun="comic" />

      {(c.siblings.previous || c.siblings.next) && (
        <nav aria-label="Other issues" className="mt-14 grid gap-4 sm:grid-cols-2">
          {c.siblings.previous ? (
            <Link to={`/comics/${c.siblings.previous.slug}`} className="rounded-2xl bg-white p-5 hover:bg-[#fafafa]">
              <span className="text-xs uppercase tracking-wide text-[#6e6e73]">← Previous issue</span>
              <span className="mt-1 block font-medium">{c.siblings.previous.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {c.siblings.next && (
            <Link to={`/comics/${c.siblings.next.slug}`} className="rounded-2xl bg-white p-5 text-right hover:bg-[#fafafa]">
              <span className="text-xs uppercase tracking-wide text-[#6e6e73]">Next issue →</span>
              <span className="mt-1 block font-medium">{c.siblings.next.title}</span>
            </Link>
          )}
        </nav>
      )}
    </>
  );
}

// ───────────────────────── reader accounts ─────────────────────────

function SignInPage() {
  const { search } = useLocation();
  const { user } = useReader();
  const nextRaw = search.get('next') ?? '/comics';
  const next = nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : '/comics';
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  useSeo({ title: 'Sign in · OpenShelves', noindex: true, description: 'Sign in to read comics on OpenShelves.' });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setFields({});
    try {
      if (mode === 'in') await signIn(email, password);
      else await register(name, email, password);
      navigate(next, { replace: true });
    } catch (err) {
      setError(err instanceof ApiFail ? err.message : 'Something went wrong. Please try again.');
      if (err instanceof ApiFail) setFields(err.fields);
    } finally {
      setBusy(false);
    }
  }

  const input = 'w-full rounded-xl border border-[#d2d2d7] bg-white px-4 py-3 text-[15px] focus-visible:outline-2 focus-visible:outline-[#0a58ca]';
  if (user)
    return (
      <div className="mx-auto max-w-md rounded-3xl bg-white p-8 text-center">
        <h1 className="text-2xl font-medium tracking-tight">You’re signed in</h1>
        <p className="mt-2 text-[#6e6e73]">{user.email}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link to={next} className="rounded-full bg-[#1c4238] px-6 py-3 text-[15px] font-medium text-white">
            Continue
          </Link>
          <button type="button" onClick={() => void signOut()} className="cursor-pointer rounded-full border border-[#d2d2d7] px-6 py-3 text-[15px] font-medium hover:bg-[#f5f5f7]">
            Sign out
          </button>
        </div>
      </div>
    );
  return (
    <div className="mx-auto max-w-md rounded-3xl bg-white p-8">
      <h1 className="text-3xl font-medium tracking-tight">{mode === 'in' ? 'Sign in' : 'Create your free account'}</h1>
      <p className="mt-2 text-[15px] text-[#6e6e73]">{mode === 'in' ? 'Sign in to read members-only comics and keep your bookmarks and place on every device.' : 'A free account lets you read members-only comics and saves your bookmarks and where you stopped.'}</p>
      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        {error && (
          <p role="alert" className="rounded-xl bg-[#fdf0ef] px-4 py-3 text-sm text-[#8c1d18]">
            {error}
          </p>
        )}
        {mode === 'up' && (
          <div>
            <label htmlFor="reader-name" className="mb-1.5 block text-sm font-medium">
              Your name
            </label>
            <input id="reader-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required aria-invalid={Boolean(fields.name) || undefined} className={input} />
          </div>
        )}
        <div>
          <label htmlFor="reader-email" className="mb-1.5 block text-sm font-medium">
            Email
          </label>
          <input id="reader-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required aria-invalid={Boolean(fields.email) || undefined} className={input} />
        </div>
        <div>
          <label htmlFor="reader-password" className="mb-1.5 block text-sm font-medium">
            Password
          </label>
          <input id="reader-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required aria-invalid={Boolean(fields.password) || undefined} className={input} />
          {mode === 'up' && <p className="mt-1 text-xs text-[#6e6e73]">At least 12 characters.</p>}
        </div>
        <button type="submit" disabled={busy} className="w-full cursor-pointer rounded-full bg-[#1c4238] px-6 py-3.5 text-[15px] font-medium text-white hover:bg-[#12302a] disabled:opacity-60">
          {busy ? 'One moment…' : mode === 'in' ? 'Sign in' : 'Create account'}
        </button>
      </form>
      <p className="mt-5 text-center text-sm text-[#6e6e73]">
        {mode === 'in' ? 'New here?' : 'Already have an account?'}{' '}
        <button type="button" className="cursor-pointer font-medium text-[#0a58ca] underline" onClick={() => (setMode(mode === 'in' ? 'up' : 'in'), setError(''), setFields({}))}>
          {mode === 'in' ? 'Create a free account' : 'Sign in'}
        </button>
      </p>
    </div>
  );
}
