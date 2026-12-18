import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ApiFail,
  fetchShelf,
  loadAccount,
  register,
  removeFromShelf,
  saveToShelf,
  signIn,
  signOut,
  updateReaderSubscriptionStatus,
  useReader,
  type ReaderSubscription,
  type ShelfBook,
  type ShelfStatus,
} from '../lib/readerAccount';
import { MOCK_PLANS } from '../api/plans';
import { Cover, LibraryLayout } from '../library/components';
import { Link, useLocation } from '../lib/router';
import { useSeo } from '../library/seo';

const STATUS_LABELS: Record<ShelfStatus, string> = {
  want_to_read: 'Want to read',
  reading: 'Reading',
  finished: 'Finished',
};

export default function ShelfApp() {
  const { search } = useLocation();
  const { ready, user } = useReader();
  const [shelf, setShelf] = useState<ShelfBook[]>([]);
  const [subscription, setSubscription] = useState<ReaderSubscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | ShelfStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useSeo({
    title: 'My Shelf · OpenShelves',
    description: 'Manage your saved OpenShelves books, reading status, and monthly hardcover box.',
    path: '/shelf',
    noindex: true,
  });

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const acc = await loadAccount();
      if (!acc.user) {
        setShelf([]);
        setSubscription(null);
      } else {
        const data = await fetchShelf();
        setShelf(data.shelf);
        setSubscription(data.subscription);
      }
    } catch (err) {
      setError(err instanceof ApiFail ? err.message : 'Could not load your shelf.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onStatusChange(bookId: string, status: ShelfStatus) {
    setBusyId(bookId);
    try {
      await saveToShelf(bookId, status);
      setShelf((prev) => prev.map((b) => (b.bookId === bookId ? { ...b, status, updatedAt: new Date().toISOString() } : b)));
    } catch (err) {
      setError(err instanceof ApiFail ? err.message : 'Could not update status.');
    } finally {
      setBusyId(null);
    }
  }

  async function onRemove(bookId: string) {
    setBusyId(bookId);
    try {
      await removeFromShelf(bookId);
      setShelf((prev) => prev.filter((b) => b.bookId !== bookId));
    } catch (err) {
      setError(err instanceof ApiFail ? err.message : 'Could not remove book.');
    } finally {
      setBusyId(null);
    }
  }

  async function onSubAction(status: 'active' | 'paused' | 'cancelled') {
    if (!subscription) return;
    setBusyId(subscription.id);
    try {
      const res = await updateReaderSubscriptionStatus(subscription.id, status);
      setSubscription(res.subscription);
    } catch (err) {
      setError(err instanceof ApiFail ? err.message : 'Could not update subscription.');
    } finally {
      setBusyId(null);
    }
  }

  const nextRaw = search.get('next');
  const next = nextRaw && nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : null;

  if (!ready || loading) {
    return (
      <LibraryLayout>
        <div className="py-20 text-center text-sm text-[#6e6e73]">Loading your shelf…</div>
      </LibraryLayout>
    );
  }

  if (!user) {
    return (
      <LibraryLayout>
        <ReaderAuthCard next={next} onAuthed={refresh} />
      </LibraryLayout>
    );
  }

  const filtered = filter === 'all' ? shelf : shelf.filter((b) => b.status === filter);
  const plan = subscription ? MOCK_PLANS.find((p) => p.id === subscription.planId) : null;

  return (
    <LibraryLayout>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-[#6e6e73]">Reader Account</p>
          <h1 className="mt-1 text-3xl font-medium tracking-tight sm:text-4xl">Welcome back, {user.name}</h1>
          <p className="mt-1 text-sm text-[#6e6e73]">{user.email}</p>
        </div>
        <div className="flex items-center gap-3">
          {next && (
            <Link to={next} className="rounded-full bg-[#1c4238] px-4 py-2 text-sm font-medium text-white hover:bg-[#12302a]">
              Back to book
            </Link>
          )}
          <button
            type="button"
            onClick={() => void signOut().then(refresh)}
            className="cursor-pointer rounded-full border border-[#d2d2d7] bg-white px-4 py-2 text-sm font-medium hover:bg-[#f5f5f7]"
          >
            Sign out
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-6 rounded-2xl bg-[#fdf0ef] px-4 py-3 text-sm text-[#8c1d18]">
          {error}
        </p>
      )}

      {/* Book Box Subscription */}
      <section aria-label="Book box subscription" className="mt-8 rounded-3xl bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-[#6e6e73]">Monthly Box</p>
            {subscription ? (
              <>
                <div className="mt-1 flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl font-medium">{plan?.name ?? subscription.planId}</h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      subscription.status === 'active'
                        ? 'bg-[#dff3e4] text-[#14532d]'
                        : subscription.status === 'paused'
                          ? 'bg-[#fdf0d0] text-[#7a4a00]'
                          : 'bg-[#ededf0] text-[#6e6e73]'
                    }`}
                  >
                    {subscription.status === 'active' ? 'Active' : subscription.status === 'paused' ? 'Paused' : 'Cancelled'}
                  </span>
                </div>
                <p className="mt-1 text-sm text-[#6e6e73]">
                  {subscription.billingCycle === 'annual' ? 'Annual billing' : 'Monthly billing'} · Next shipment: {subscription.nextShipmentDate}
                </p>
                {subscription.genres && subscription.genres.length > 0 && (
                  <p className="mt-2 text-xs text-[#6e6e73]">Taste profile: {subscription.genres.join(', ')}</p>
                )}
              </>
            ) : (
              <>
                <h2 className="mt-1 text-xl font-medium">No active box subscription yet</h2>
                <p className="mt-1 text-sm text-[#6e6e73]">Pick your genres and start a monthly hardcover box from the home page.</p>
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {subscription ? (
              <>
                {subscription.status === 'active' && (
                  <button
                    type="button"
                    disabled={busyId === subscription.id}
                    onClick={() => void onSubAction('paused')}
                    className="cursor-pointer rounded-full border border-[#d2d2d7] px-4 py-2 text-xs font-medium hover:bg-[#f5f5f7] disabled:opacity-50"
                  >
                    Pause box
                  </button>
                )}
                {subscription.status === 'paused' && (
                  <button
                    type="button"
                    disabled={busyId === subscription.id}
                    onClick={() => void onSubAction('active')}
                    className="cursor-pointer rounded-full bg-[#1c4238] px-4 py-2 text-xs font-medium text-white hover:bg-[#12302a] disabled:opacity-50"
                  >
                    Resume box
                  </button>
                )}
                {subscription.status !== 'cancelled' && (
                  <button
                    type="button"
                    disabled={busyId === subscription.id}
                    onClick={() => void onSubAction('cancelled')}
                    className="cursor-pointer rounded-full border border-[#f1b8b4] px-4 py-2 text-xs font-medium text-[#8c1d18] hover:bg-[#fdf0ef] disabled:opacity-50"
                  >
                    Cancel
                  </button>
                )}
              </>
            ) : (
              <a href="/#pricing" className="rounded-full bg-[#1c4238] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#12302a]">
                Start your box
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Personal Bookshelf */}
      <section aria-label="Personal bookshelf" className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-2xl font-medium tracking-tight">Personal Bookshelf ({shelf.length})</h2>
          <div className="flex flex-wrap gap-2">
            {(['all', 'want_to_read', 'reading', 'finished'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                  filter === key ? 'bg-[#1c4238] text-white' : 'bg-white text-[#1c4238] hover:bg-[#ededf0]'
                }`}
              >
                {key === 'all' ? 'All' : STATUS_LABELS[key]}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="mt-6 rounded-3xl bg-white p-10 text-center">
            <p className="text-[#6e6e73]">
              {shelf.length === 0 ? 'Your shelf is empty. Browse the library and save books you want to read.' : 'No books in this status yet.'}
            </p>
            <Link to="/library" className="mt-4 inline-block rounded-full bg-[#1c4238] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#12302a]">
              Browse library
            </Link>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4">
            {filtered.map((item) => (
              <div key={item.bookId} className="flex flex-col rounded-2xl bg-white p-3.5 shadow-sm">
                <Link to={`/books/${item.slug}`} className="group block">
                  <Cover book={{ title: item.title, thumbUrl: item.thumbUrl, coverUrl: item.thumbUrl }} />
                  <h3 className="mt-3 line-clamp-2 text-[15px] font-medium group-hover:underline">{item.title}</h3>
                  {item.authors.length > 0 && <p className="mt-0.5 line-clamp-1 text-xs text-[#6e6e73]">{item.authors.join(', ')}</p>}
                </Link>
                <div className="mt-3 flex items-center gap-2 pt-2 border-t border-[#1c4238]/8">
                  <select
                    aria-label={`Reading status for ${item.title}`}
                    value={item.status}
                    disabled={busyId === item.bookId}
                    onChange={(e) => void onStatusChange(item.bookId, e.target.value as ShelfStatus)}
                    className="min-w-0 flex-1 rounded-lg border border-[#d2d2d7] bg-[#f5f5f7] px-2 py-1.5 text-xs font-medium"
                  >
                    <option value="want_to_read">Want to read</option>
                    <option value="reading">Reading</option>
                    <option value="finished">Finished</option>
                  </select>
                  <button
                    type="button"
                    disabled={busyId === item.bookId}
                    onClick={() => void onRemove(item.bookId)}
                    className="cursor-pointer rounded-lg px-2 py-1.5 text-xs text-[#8c1d18] hover:bg-[#fdf0ef] disabled:opacity-50"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </LibraryLayout>
  );
}

function ReaderAuthCard({ next, onAuthed }: { next: string | null; onAuthed: () => Promise<void> }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'in') await signIn(email, password);
      else await register(name, email, password);
      await onAuthed();
    } catch (err) {
      setError(err instanceof ApiFail ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md rounded-3xl bg-white p-8 shadow-sm">
      <h1 className="text-3xl font-medium tracking-tight">{mode === 'in' ? 'Sign in to My Shelf' : 'Create your reader account'}</h1>
      <p className="mt-2 text-sm text-[#6e6e73]">
        Save books to your personal bookshelf, manage your monthly box, and sync comic bookmarks across devices.
      </p>
      {next && <p className="mt-2 text-xs text-[#1c4238]">Sign in to continue back to your book.</p>}
      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        {error && (
          <p role="alert" className="rounded-xl bg-[#fdf0ef] px-4 py-3 text-sm text-[#8c1d18]">
            {error}
          </p>
        )}
        {mode === 'up' && (
          <div>
            <label htmlFor="shelf-name" className="mb-1 block text-xs font-medium text-[#6e6e73]">
              Name
            </label>
            <input
              id="shelf-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[#d2d2d7] bg-white px-4 py-3 text-[15px]"
            />
          </div>
        )}
        <div>
          <label htmlFor="shelf-email" className="mb-1 block text-xs font-medium text-[#6e6e73]">
            Email
          </label>
          <input
            id="shelf-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-[#d2d2d7] bg-white px-4 py-3 text-[15px]"
          />
        </div>
        <div>
          <label htmlFor="shelf-password" className="mb-1 block text-xs font-medium text-[#6e6e73]">
            Password {mode === 'up' && <span className="text-[#6e6e73]">(12+ characters)</span>}
          </label>
          <input
            id="shelf-password"
            type="password"
            required
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-[#d2d2d7] bg-white px-4 py-3 text-[15px]"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="w-full cursor-pointer rounded-full bg-[#1c4238] px-6 py-3 text-[15px] font-medium text-white hover:bg-[#12302a] disabled:opacity-50"
        >
          {busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}
        </button>
      </form>
      <p className="mt-5 text-center text-sm text-[#6e6e73]">
        {mode === 'in' ? 'New to OpenShelves? ' : 'Already have an account? '}
        <button
          type="button"
          onClick={() => {
            setMode(mode === 'in' ? 'up' : 'in');
            setError('');
          }}
          className="cursor-pointer font-medium text-[#1c4238] underline"
        >
          {mode === 'in' ? 'Create a free account' : 'Sign in'}
        </button>
      </p>
    </div>
  );
}
