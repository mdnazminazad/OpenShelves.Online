import { useEffect, useRef, useState, type FormEvent } from 'react';
import { assetUrl } from '../lib/apiOrigin';
import { ApiFail, loadAccount, useReader } from '../lib/readerAccount';
import { Link, navigate } from '../lib/router';
import { addToMyCollection, createMyCollection, deleteMyCollection, fetchCollection, fetchCollections, fetchMyCollections, removeFromMyCollection, updateMyCollection, type CollectionCard, type CollectionDetail, type MyCollection } from '../lib/engageApi';
import { BookCard, Breadcrumbs } from './components';
import { useSeo } from './seo';

const msg = (err: unknown, fallback: string) => (err instanceof ApiFail || err instanceof Error ? err.message : fallback);

/** Four covers in a tile */
function Mosaic({ covers }: { covers: Array<string | null> }) {
  return (
    <div className="grid aspect-[4/3] grid-cols-2 gap-1 overflow-hidden rounded-2xl bg-[#e9e6df]" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (covers[i] ? <img key={i} src={assetUrl(covers[i])!} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span key={i} className="bg-[#d9d4c7]" />))}
    </div>
  );
}

export function CollectionsIndexPage() {
  const { user } = useReader();
  const [items, setItems] = useState<CollectionCard[] | null>(null);
  const [error, setError] = useState('');
  useSeo({ title: 'Collections · OpenShelves', description: 'Themed shelves of books and comics, hand-picked with a note on why they belong together.', path: '/collections' });
  useEffect(() => {
    void loadAccount().catch(() => undefined);
    fetchCollections()
      .then((r) => setItems(r.items))
      .catch((e) => setError(msg(e, 'Could not load the collections.')));
  }, []);
  return (
    <>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-medium leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl">Collections</h1>
          <p className="mt-3 max-w-2xl text-[17px] text-[#3a3a3c]">Themed shelves of books and comics, picked by our curators and by readers.</p>
        </div>
        <Link to={user ? '/collections/mine' : '/shelf?next=%2Fcollections%2Fmine'} className="rounded-full bg-[#1c4238] px-6 py-3 text-[15px] font-medium text-white hover:bg-[#12302a]">
          {user ? 'My collections' : 'Sign in to make your own'}
        </Link>
      </header>
      {error && <p role="alert" className="rounded-2xl bg-white p-8 text-center text-[#8c1d18]">{error}</p>}
      {!items && !error && <p className="py-16 text-center text-[#6e6e73]">Loading collections…</p>}
      {items && items.length === 0 && <p className="rounded-2xl bg-white p-10 text-center text-[#6e6e73]">No collections have been shared yet.</p>}
      {items && items.length > 0 && (
        <ul className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((c) => (
            <li key={c.slug}>
              <Link to={`/collections/${c.slug}`} className="group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0a58ca]">
                <Mosaic covers={c.covers} />
                <h2 className="mt-3 text-xl font-semibold tracking-tight group-hover:underline">{c.title}</h2>
                {c.intro && <p className="mt-1 line-clamp-2 text-[15px] text-[#3a3a3c]">{c.intro}</p>}
                <p className="mt-1 text-sm text-[#6e6e73]">
                  {c.count} {c.count === 1 ? 'title' : 'titles'} · by {c.by}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function CollectionPage({ slug }: { slug: string }) {
  const [data, setData] = useState<CollectionDetail | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'notfound' | 'error'>('loading');
  const [note, setNote] = useState('');
  const load = () =>
    fetchCollection(slug)
      .then((d) => (setData(d), setState('ready')))
      .catch((e) => setState(e instanceof ApiFail && e.status === 404 ? 'notfound' : 'error'));
  useEffect(() => {
    void loadAccount().then(load).catch(load);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
  const c = data?.collection;
  useSeo({
    title: c ? `${c.title} · OpenShelves collection` : 'Collection · OpenShelves',
    description: (c?.intro ?? 'A themed shelf of books and comics on OpenShelves.').slice(0, 160),
    path: `/collections/${slug}`,
    noindex: c?.status !== 'published',
  });
  if (state === 'loading') return <p className="py-16 text-center text-[#6e6e73]">Loading…</p>;
  if (state !== 'ready' || !data || !c) {
    return (
      <div className="rounded-2xl bg-white p-10 text-center">
        <h1 className="text-xl font-semibold">{state === 'notfound' ? 'We couldn’t find that collection' : 'Something went wrong'}</h1>
        <p className="mt-2">
          <Link to="/collections" className="underline">
            See all collections
          </Link>
        </p>
      </div>
    );
  }
  const share = async () => {
    const url = `${window.location.origin}/collections/${c.slug}`;
    try {
      if (navigator.share) await navigator.share({ title: c.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setNote('Link copied.');
      }
    } catch {
      /* cancelled */
    }
  };
  return (
    <article>
      <Breadcrumbs items={[{ name: 'Collections', to: '/collections' }, { name: c.title }]} />
      <header className="mb-10 max-w-3xl">
        {c.status !== 'published' && <p className="mb-2 inline-block rounded-full bg-[#fdf0d0] px-3 py-1 text-xs font-medium text-[#7a4a00]">{c.status === 'hidden' ? 'Hidden by a moderator' : 'Private draft: only you can see this'}</p>}
        <h1 className="text-4xl font-medium leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl">{c.title}</h1>
        {c.intro && (
          <div className="mt-4 space-y-3 text-[17px] leading-relaxed text-[#2c2c2e]">
            {c.intro.split(/\n{2,}/).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        )}
        <p className="mt-4 flex flex-wrap items-center gap-3 text-sm text-[#6e6e73]">
          <span>
            Curated by {c.by} · {data.items.length} {data.items.length === 1 ? 'title' : 'titles'}
          </span>
          {c.status === 'published' && (
            <button type="button" onClick={() => void share()} className="cursor-pointer rounded-full border border-[#d2d2d7] bg-white px-4 py-1.5 font-medium text-[#1c4238] hover:bg-[#f5f5f7]">
              Share
            </button>
          )}
          {note && <span role="status">{note}</span>}
        </p>
      </header>
      {data.items.length === 0 ? (
        <p className="rounded-2xl bg-white p-10 text-center text-[#6e6e73]">Nothing on this shelf yet.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {data.items.map((i) => (
            <li key={i.id}>
              {i.kind === 'book' && i.book ? (
                <BookCard book={i.book} />
              ) : i.comic ? (
                <article>
                  <Link to={`/comics/${i.comic.slug}`} className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0a58ca]">
                    <div className="aspect-[3/4] overflow-hidden rounded-2xl bg-[#e9e6df] shadow-[0_14px_30px_rgba(0,0,0,0.12)]">{i.comic.coverThumbUrl && <img src={assetUrl(i.comic.coverThumbUrl)!} alt={`Cover of ${i.comic.title}`} loading="lazy" className="h-full w-full object-cover" />}</div>
                    <h3 className="mt-3 text-[15px] font-semibold leading-snug">{i.comic.title}</h3>
                  </Link>
                  <p className="text-[13px] text-[#6e6e73]">Comic{i.comic.series ? ` · ${i.comic.series.name}` : ''}</p>
                </article>
              ) : null}
              {i.note && <p className="mt-2 text-[13px] italic leading-snug text-[#3a3a3c]">“{i.note}”</p>}
              {c.mine && (
                <button type="button" className="mt-1 cursor-pointer text-xs text-[#8c1d18] underline" onClick={() => void removeFromMyCollection(c.id, i.id).then(load)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function MyCollectionsPage() {
  const { user, ready } = useReader();
  const [items, setItems] = useState<MyCollection[] | null>(null);
  const [title, setTitle] = useState('');
  const [intro, setIntro] = useState('');
  const [note, setNote] = useState('');
  useSeo({ title: 'My collections · OpenShelves', description: 'Your own themed shelves.', path: '/collections/mine', noindex: true });
  const load = () => fetchMyCollections().then((r) => setItems(r.items)).catch((e) => setNote(msg(e, 'Could not load your collections.')));
  useEffect(() => {
    void loadAccount().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (user) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);
  if (ready && !user) {
    return (
      <p className="rounded-2xl bg-white p-10 text-center">
        <Link to="/shelf?next=%2Fcollections%2Fmine" className="font-medium underline">
          Sign in
        </Link>{' '}
        to make your own collections.
      </p>
    );
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    try {
      await createMyCollection(title.trim(), intro.trim());
      setTitle('');
      setIntro('');
      setNote('');
      await load();
    } catch (err) {
      setNote(msg(err, 'Could not create the collection.'));
    }
  }
  return (
    <>
      <Breadcrumbs items={[{ name: 'Collections', to: '/collections' }, { name: 'Mine' }]} />
      <h1 className="mb-8 text-4xl font-medium tracking-tight sm:text-5xl">My collections</h1>
      <form onSubmit={create} className="mb-10 max-w-2xl space-y-3 rounded-2xl bg-white p-5">
        <h2 className="font-semibold">Start a collection</h2>
        <div>
          <label htmlFor="mc-title" className="text-sm font-medium">
            Name
          </label>
          <input id="mc-title" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Rainy weekend reads" className="mt-1 w-full rounded-xl border border-[#d2d2d7] px-4 py-2.5 text-[15px]" />
        </div>
        <div>
          <label htmlFor="mc-intro" className="text-sm font-medium">
            Why these? <span className="font-normal text-[#6e6e73]">(optional)</span>
          </label>
          <textarea id="mc-intro" rows={3} maxLength={4000} value={intro} onChange={(e) => setIntro(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d2d2d7] px-4 py-2.5 text-[15px]" />
        </div>
        <button className="cursor-pointer rounded-full bg-[#1c4238] px-6 py-2.5 text-[15px] font-medium text-white hover:bg-[#12302a]">Create</button>
        <p className="text-xs text-[#6e6e73]">New collections are private. Add titles from any book or comic page, then publish it to share the link.</p>
      </form>
      {note && (
        <p role="alert" className="mb-4 text-sm text-[#8c1d18]">
          {note}
        </p>
      )}
      {items && items.length === 0 && <p className="text-[#6e6e73]">You have no collections yet.</p>}
      <ul className="space-y-3">
        {items?.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4">
            <div className="min-w-0">
              <Link to={`/collections/${c.slug}`} className="font-semibold underline-offset-4 hover:underline">
                {c.title}
              </Link>
              <p className="text-sm text-[#6e6e73]">
                {c.bookIds.length + c.comicIds.length} titles · {c.status === 'published' ? 'Shared' : c.status === 'hidden' ? 'Hidden by a moderator' : 'Private'}
              </p>
            </div>
            <div className="flex items-center gap-2 text-sm">
              {c.status !== 'hidden' && (
                <button type="button" className="cursor-pointer rounded-full border border-[#d2d2d7] px-4 py-1.5 font-medium hover:bg-[#f5f5f7]" onClick={() => void updateMyCollection(c.id, { status: c.status === 'published' ? 'draft' : 'published' }).then(load).catch((e) => setNote(msg(e, 'Could not change it.')))}>
                  {c.status === 'published' ? 'Make private' : 'Publish'}
                </button>
              )}
              <button
                type="button"
                className="cursor-pointer rounded-full px-3 py-1.5 text-[#8c1d18] hover:bg-[#fbeceb]"
                onClick={() => window.confirm(`Delete “${c.title}”? The books stay in the library.`) && void deleteMyCollection(c.id).then(load)}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** "Add to a collection" for a signed-in reader, on a book or comic page */
export function AddToCollection({ bookId, comicId }: { bookId?: string; comicId?: string }) {
  const { user } = useReader();
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState<MyCollection[]>([]);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const wrap = useRef<HTMLDivElement>(null);
  const load = () => fetchMyCollections().then((r) => setMine(r.items)).catch(() => undefined);
  useEffect(() => {
    if (open && user) void load();
  }, [open, user]);
  useEffect(() => {
    const close = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  if (!user) return null;
  const has = (c: MyCollection) => (bookId ? c.bookIds.includes(bookId) : comicId ? c.comicIds.includes(comicId) : false);
  async function add(id: string) {
    try {
      await addToMyCollection(id, bookId ? { bookId } : { comicId });
      setNote('Added.');
      await load();
    } catch (err) {
      setNote(msg(err, 'Could not add it.'));
    }
  }
  return (
    <div ref={wrap} className="relative">
      <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)} className="cursor-pointer rounded-full border border-[#1c4238]/20 bg-white px-5 py-3 text-[15px] font-medium hover:bg-[#f5f5f7]">
        Add to collection
      </button>
      {open && (
        <div className="absolute left-0 top-full z-40 mt-2 w-72 rounded-2xl border border-[#d2d2d7] bg-white p-3 shadow-xl">
          {mine.length === 0 && <p className="px-2 py-1 text-sm text-[#6e6e73]">You have no collections yet. Name one below.</p>}
          <ul className="max-h-48 overflow-y-auto">
            {mine.map((c) => (
              <li key={c.id}>
                <button type="button" disabled={has(c)} onClick={() => void add(c.id)} className="flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-[15px] hover:bg-[#f5f5f7] disabled:cursor-default disabled:opacity-60">
                  <span className="truncate">{c.title}</span>
                  {has(c) && <span aria-label="Already in this collection">✓</span>}
                </button>
              </li>
            ))}
          </ul>
          <form
            className="mt-2 flex gap-2 border-t border-[#e5e5ea] pt-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              try {
                const { id } = await createMyCollection(name.trim());
                setName('');
                await add(id);
              } catch (err) {
                setNote(msg(err, 'Could not create it.'));
              }
            }}
          >
            <label htmlFor="new-coll" className="sr-only">
              New collection name
            </label>
            <input id="new-coll" value={name} onChange={(e) => setName(e.target.value)} placeholder="New collection" className="min-w-0 flex-1 rounded-full border border-[#d2d2d7] px-3 py-1.5 text-sm" />
            <button className="cursor-pointer rounded-full bg-[#1c4238] px-3 py-1.5 text-sm text-white">Create</button>
          </form>
          {note && (
            <p role="status" className="mt-2 text-xs text-[#6e6e73]">
              {note} <button type="button" className="underline" onClick={() => navigate('/collections/mine')}>My collections</button>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
