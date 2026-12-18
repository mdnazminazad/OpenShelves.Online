import { useEffect, useRef, useState, type ReactNode } from 'react';
import './admin.css';
import { get, type Book, type Permission } from './api';
import { AuthProvider, useAuth } from './auth';
import { ForgotPasswordPage, LoginPage, ResetPasswordPage, Brand } from './pages/AuthPages';
import { AccountPage } from './pages/AccountPage';
import { ActivityPage } from './pages/ActivityPage';
import { BookFormPage } from './pages/BookFormPage';
import { BookPreviewPage } from './pages/BookPreviewPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { BooksPage } from './pages/BooksPage';
import { CollectionsAdminPage } from './pages/CollectionsAdminPage';
import { ReviewsAdminPage } from './pages/ReviewsAdminPage';
import { WaitlistAdminPage } from './pages/WaitlistAdminPage';
import { ComicFormPage } from './pages/ComicFormPage';
import { ComicUploadPage } from './pages/ComicUploadPage';
import { ComicsPage } from './pages/ComicsPage';
import { DashboardPage } from './pages/DashboardPage';
import { FeaturedPage } from './pages/FeaturedPage';
import { HomepagePage } from './pages/HomepagePage';
import { SettingsPage } from './pages/SettingsPage';
import { SystemPage } from './pages/SystemPage';
import { TaxonomyPage } from './pages/TaxonomyPage';
import { UploadPage } from './pages/UploadPage';
import { UsersPage } from './pages/UsersPage';
import { VisualsPage } from './pages/VisualsPage';
import { Link, navigate, useLocation } from './router';
import { Button, Loading, ToastProvider, cx, useDebounced } from './ui';

type Tone = 'jade' | 'sky' | 'coral' | 'gold';
const GROUPS = ['', 'Library', 'Website', 'Team and system'] as const;
const NAV: Array<{ to: string; label: string; group: (typeof GROUPS)[number]; tone: Tone; permission?: Permission; match: (p: string) => boolean }> = [
  { to: '/admin', label: 'Dashboard', group: '', tone: 'jade', match: (p) => p === '/admin' },
  { to: '/admin/books', label: 'Books', group: 'Library', tone: 'jade', permission: 'books:read', match: (p) => p.startsWith('/admin/books') },
  { to: '/admin/comics', label: 'Comics', group: 'Library', tone: 'coral', permission: 'comics:read', match: (p) => p.startsWith('/admin/comics') },
  { to: '/admin/collections', label: 'Collections', group: 'Library', tone: 'gold', permission: 'books:read', match: (p) => p === '/admin/collections' },
  { to: '/admin/reviews', label: 'Reviews', group: 'Library', tone: 'coral', permission: 'books:read', match: (p) => p === '/admin/reviews' },
  { to: '/admin/waitlist', label: 'Waitlist', group: 'Library', tone: 'sky', permission: 'books:update', match: (p) => p === '/admin/waitlist' },
  { to: '/admin/featured', label: 'Featured order', group: 'Library', tone: 'gold', permission: 'books:feature', match: (p) => p === '/admin/featured' },
  { to: '/admin/authors', label: 'Authors', group: 'Library', tone: 'sky', permission: 'taxonomy:read', match: (p) => p === '/admin/authors' },
  { to: '/admin/categories', label: 'Categories', group: 'Library', tone: 'sky', permission: 'taxonomy:read', match: (p) => p === '/admin/categories' },
  { to: '/admin/tags', label: 'Tags', group: 'Library', tone: 'sky', permission: 'taxonomy:read', match: (p) => p === '/admin/tags' },
  { to: '/admin/homepage', label: 'Homepage', group: 'Website', tone: 'jade', permission: 'homepage:edit', match: (p) => p === '/admin/homepage' },
  { to: '/admin/visuals', label: 'Homepage visuals', group: 'Website', tone: 'coral', permission: 'visuals:edit', match: (p) => p === '/admin/visuals' },
  { to: '/admin/users', label: 'Staff', group: 'Team and system', tone: 'sky', permission: 'users:manage', match: (p) => p === '/admin/users' },
  { to: '/admin/analytics', label: 'Analytics', group: 'Team and system', tone: 'jade', permission: 'activity:view', match: (p) => p === '/admin/analytics' },
  { to: '/admin/activity', label: 'Activity', group: 'Team and system', tone: 'gold', permission: 'activity:view', match: (p) => p === '/admin/activity' },
  { to: '/admin/system', label: 'Error log', group: 'Team and system', tone: 'coral', permission: 'settings:manage', match: (p) => p === '/admin/system' },
  { to: '/admin/settings', label: 'Settings', group: 'Team and system', tone: 'jade', permission: 'settings:manage', match: (p) => p === '/admin/settings' },
  { to: '/admin/account', label: 'My account', group: 'Team and system', tone: 'sky', match: (p) => p === '/admin/account' },
];

export default function AdminApp() {
  useEffect(() => {
    // the admin must never be indexed
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    document.documentElement.lang ||= 'en';
    // the admin's own typefaces (Outfit for headings, Albert Sans for text), loaded only here
    const fonts = document.createElement('link');
    fonts.rel = 'stylesheet';
    fonts.href = 'https://fonts.googleapis.com/css2?family=Outfit:wght@200;300;400;500&family=Albert+Sans:wght@400;500;600&display=swap';
    document.head.appendChild(fonts);
    return () => {
      meta.remove();
      fonts.remove();
    };
  }, []);

  return (
    <div className="adm">
      <AuthProvider>
        <ToastProvider>
          <Router />
        </ToastProvider>
      </AuthProvider>
    </div>
  );
}

function Router() {
  const { path } = useLocation();
  const { state } = useAuth();

  if (path === '/admin/forgot-password') return <ForgotPasswordPage />;
  if (path === '/admin/reset-password') return <ResetPasswordPage />;
  if (state.status === 'loading') return <div className="grid min-h-screen place-items-center"><Loading label="Loading admin…" /></div>;
  if (state.status !== 'ready') {
    if (path !== '/admin/login') {
      const next = path !== '/admin' ? `?next=${encodeURIComponent(path + window.location.search)}` : '';
      return <Redirect to={`/admin/login${next}`} />;
    }
    return <LoginPage />;
  }
  if (path === '/admin/login') {
    const next = new URLSearchParams(window.location.search).get('next');
    return <Redirect to={next && next.startsWith('/admin') && !next.startsWith('//') ? next : '/admin'} />;
  }
  return <Shell path={path} />;
}

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}

function Shell({ path }: { path: string }) {
  const { user, can, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [path]);

  const items = NAV.filter((n) => !n.permission || can(n.permission));
  const groups = GROUPS.map((g) => ({ g, items: items.filter((n) => n.group === g) })).filter((x) => x.items.length > 0);
  const devBanner = Boolean(user?.appEnv && user.appEnv !== 'production');
  const barTop = devBanner ? 44 : 16;

  let page: ReactNode;
  const bookEdit = path.match(/^\/admin\/books\/([0-9a-f-]{36})$/);
  const bookPreview = path.match(/^\/admin\/books\/([0-9a-f-]{36})\/preview$/);
  const comicEdit = path.match(/^\/admin\/comics\/([0-9a-f-]{36})$/);
  if (path === '/admin') page = <DashboardPage />;
  else if (path === '/admin/comics') page = can('comics:read') ? <ComicsPage /> : <Forbidden />;
  else if (path === '/admin/comics/upload') page = can('comics:create') ? <ComicUploadPage /> : <Forbidden />;
  else if (comicEdit) page = can('comics:read') ? <ComicFormPage key={comicEdit[1]} id={comicEdit[1]!} /> : <Forbidden />;
  else if (path === '/admin/books') page = <BooksPage />;
  else if (path === '/admin/books/upload') page = can('books:create') ? <UploadPage /> : <Forbidden />;
  else if (path === '/admin/books/new') page = can('books:create') ? <BookFormPage /> : <Forbidden />;
  else if (bookPreview) page = <BookPreviewPage key={bookPreview[1]} id={bookPreview[1]!} />;
  else if (bookEdit) page = <BookFormPage key={bookEdit[1]} id={bookEdit[1]} />;
  else if (path === '/admin/featured') page = can('books:feature') ? <FeaturedPage /> : <Forbidden />;
  else if (path === '/admin/tags') page = can('taxonomy:read') ? <TaxonomyPage kind="tags" /> : <Forbidden />;
  else if (path === '/admin/homepage') page = can('homepage:edit') ? <HomepagePage /> : <Forbidden />;
  else if (path === '/admin/visuals') page = can('visuals:edit') ? <VisualsPage /> : <Forbidden />;
  else if (path === '/admin/system') page = can('settings:manage') ? <SystemPage /> : <Forbidden />;
  else if (path === '/admin/settings') page = can('settings:manage') ? <SettingsPage /> : <Forbidden />;
  else if (path === '/admin/authors') page = can('taxonomy:read') ? <TaxonomyPage kind="authors" /> : <Forbidden />;
  else if (path === '/admin/categories') page = can('taxonomy:read') ? <TaxonomyPage kind="categories" /> : <Forbidden />;
  else if (path === '/admin/users') page = can('users:manage') ? <UsersPage /> : <Forbidden />;
  else if (path === '/admin/activity') page = can('activity:view') ? <ActivityPage /> : <Forbidden />;
  else if (path === '/admin/collections') page = can('books:read') ? <CollectionsAdminPage /> : <Forbidden />;
  else if (path === '/admin/reviews') page = can('books:read') ? <ReviewsAdminPage /> : <Forbidden />;
  else if (path === '/admin/waitlist') page = can('books:update') ? <WaitlistAdminPage /> : <Forbidden />;
  else if (path === '/admin/analytics') page = can('activity:view') ? <AnalyticsPage /> : <Forbidden />;
  else if (path === '/admin/account') page = <AccountPage />;
  else page = <NotFound />;

  return (
    <div>
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-full focus:bg-white focus:px-5 focus:py-2.5 focus:shadow-lg">
        Skip to content
      </a>

      {devBanner && (
        <div role="status" className="fixed inset-x-0 top-0 z-[150] bg-[#f0c980] px-3 py-1 text-center text-xs font-semibold uppercase tracking-wide text-[#4a3300]">
          {user?.appEnv === 'staging' ? 'Staging: a test copy. Changes here do not affect the live site.' : 'Development environment'}
        </div>
      )}

      <header className="fixed inset-x-0 z-40 px-3 sm:px-5" style={{ top: barTop }}>
        <div className="adm-bar mx-auto flex max-w-[112rem] items-center gap-3 rounded-full py-2.5 pl-3 pr-3 sm:pl-5">
          <button
            type="button"
            className="adm-btn grid h-10 w-10 flex-none cursor-pointer place-items-center rounded-full lg:hidden"
            aria-label="Menu"
            aria-expanded={menuOpen}
            aria-controls="admin-nav"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M5 8h14M5 12h14M5 16h14" strokeLinecap="round" />
            </svg>
          </button>
          <Link to="/admin" className="flex-none rounded-full" aria-label="OpenShelves admin home">
            <Brand />
          </Link>
          <div className="mx-auto flex min-w-0 max-w-xl flex-1">{can('books:read') ? <GlobalSearch /> : <div className="flex-1" />}</div>
          {can('books:create') && (
            <div className="hidden flex-none sm:block">
              <Button onClick={() => navigate('/admin/books/new')}>Add book</Button>
            </div>
          )}
        </div>
      </header>

      {menuOpen && <div className="fixed inset-0 z-30 bg-[#232d3c]/30 backdrop-blur-[2px] lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden="true" />}

      <aside
        id="admin-nav"
        className={cx('adm-side fixed bottom-3 left-3 z-40 flex w-[17rem] flex-col rounded-[30px] p-3 transition-transform duration-300 sm:left-5 lg:translate-x-0', menuOpen ? 'translate-x-0' : '-translate-x-[120%]')}
        style={{ top: barTop + 76 }}
      >
        <nav aria-label="Admin" className="min-h-0 flex-1 overflow-y-auto pr-1">
          {groups.map(({ g, items: list }) => (
            <div key={g || 'main'} className="mb-2">
              {g && <p className="adm-eyebrow mb-1.5 mt-3 px-3 text-[0.62rem]">{g}</p>}
              <ul className="space-y-1">
                {list.map((n) => (
                  <li key={n.to}>
                    <Link to={n.to} aria-current={n.match(path) ? 'page' : undefined} className="adm-nav">
                      <span className={`adm-pip adm-pip-${n.tone}`} aria-hidden="true" />
                      {n.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="mt-2 border-t border-[var(--a-line)] pt-3">
          <div className="adm-well flex items-center gap-3 rounded-[22px] p-3">
            <span aria-hidden="true" className="adm-tile adm-tile-sky !h-10 !w-10 !rounded-[14px] text-sm font-semibold text-[#1d3a34]">
              {(user?.name ?? '?').slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{user?.name}</span>
              <span className="block truncate text-xs text-[var(--a-ink2)]">{user?.roleLabel}</span>
            </span>
          </div>
          <div className="mt-3 flex gap-2">
            <Link to="/" className="adm-btn flex-1 rounded-full px-3 py-2 text-center text-xs font-semibold">
              View site
            </Link>
            <button type="button" onClick={() => logout().then(() => navigate('/admin/login'))} className="adm-btn flex-1 cursor-pointer rounded-full px-3 py-2 text-center text-xs font-semibold">
              Sign out
            </button>
          </div>
          <p className="mt-3 px-1 text-[0.68rem] leading-snug text-[var(--a-ink2)]">
            Look inspired by Celadon, a free template by{' '}
            <a href="https://templatemo.com" target="_blank" rel="nofollow noopener" className="underline">
              TemplateMo
            </a>
            .
          </p>
        </div>
      </aside>

      <div className="lg:pl-[18.75rem]" style={{ paddingTop: barTop + 84 }}>
        <main id="admin-main" tabIndex={-1} className="mx-auto max-w-6xl px-3 pb-14 outline-none sm:px-5 lg:px-6">
          {page}
        </main>
      </div>
    </div>
  );
}
/** One box that searches books, authors and categories at once */
function GlobalSearch() {
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim(), 250);
  const [result, setResult] = useState<{ books: Book[]; authors: Array<{ id: string; name: string }>; categories: Array<{ id: string; name: string }> } | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!term) {
      setResult(null);
      return;
    }
    let live = true;
    get<NonNullable<typeof result>>('/search', { q: term })
      .then((r) => live && setResult(r))
      .catch(() => live && setResult(null));
    return () => {
      live = false;
    };
  }, [term]);

  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const go = (to: string) => {
    setOpen(false);
    setQ('');
    navigate(to);
  };
  const empty = result && !result.books.length && !result.authors.length && !result.categories.length;

  return (
    <div ref={box} className="relative flex-1" role="search">
      <label htmlFor="global-search" className="sr-only">
        Search books, authors and categories
      </label>
      <input
        id="global-search"
        type="search"
        value={q}
        placeholder="Search books, authors, ISBNs…"
        autoComplete="off"
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          if (e.key === 'Enter' && q.trim()) go(`/admin/books?q=${encodeURIComponent(q.trim())}`);
        }}
        className="w-full max-w-xl rounded-full border border-[var(--a-line)] bg-white px-4 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-[var(--a-jade-ink)]"
      />
      {open && term && (
        <div className="absolute left-0 top-full z-50 mt-2 w-full max-w-xl overflow-hidden rounded-2xl bg-white p-2 shadow-2xl ring-1 ring-black/5" aria-live="polite">
          {!result && <p className="px-3 py-2 text-sm text-[var(--a-ink2)]">Searching…</p>}
          {empty && <p className="px-3 py-2 text-sm text-[var(--a-ink2)]">Nothing found for “{term}”.</p>}
          {result && result.books.length > 0 && (
            <Group title="Books">
              {result.books.map((b) => (
                <Row key={b.id} onClick={() => go(`/admin/books/${b.id}`)} primary={b.title} secondary={b.authors.map((a) => a.name).join(', ') || 'No author'} />
              ))}
              <Row onClick={() => go(`/admin/books?q=${encodeURIComponent(term)}`)} primary={`See all books matching “${term}”`} />
            </Group>
          )}
          {result && result.authors.length > 0 && (
            <Group title="Authors">
              {result.authors.map((a) => (
                <Row key={a.id} onClick={() => go(`/admin/books?authorId=${a.id}`)} primary={a.name} secondary="Show their books" />
              ))}
            </Group>
          )}
          {result && result.categories.length > 0 && (
            <Group title="Categories">
              {result.categories.map((c) => (
                <Row key={c.id} onClick={() => go(`/admin/books?categoryId=${c.id}`)} primary={c.name} secondary="Show books in this category" />
              ))}
            </Group>
          )}
        </div>
      )}
    </div>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="py-1">
    <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--a-ink2)]">{title}</p>
    {children}
  </div>
);
const Row = ({ primary, secondary, onClick }: { primary: string; secondary?: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="flex w-full cursor-pointer flex-col rounded-xl px-3 py-2 text-left hover:bg-[var(--a-sunk-soft)] focus-visible:bg-[var(--a-sunk-soft)] focus-visible:outline-2 focus-visible:outline-[var(--a-jade-ink)]">
    <span className="text-sm font-medium">{primary}</span>
    {secondary && <span className="text-xs text-[var(--a-ink2)]">{secondary}</span>}
  </button>
);

const Forbidden = () => (
  <div role="alert" className="rounded-2xl bg-white p-8 text-center">
    <h1 className="text-xl font-semibold">You don’t have access to this page</h1>
    <p className="mt-1 text-sm text-[var(--a-ink2)]">Ask a Super Admin if you need it.</p>
  </div>
);
const NotFound = () => (
  <div className="rounded-2xl bg-white p-8 text-center">
    <h1 className="text-xl font-semibold">Page not found</h1>
    <p className="mt-2 text-sm">
      <Link to="/admin" className="text-[var(--a-jade-ink)] underline">
        Back to the dashboard
      </Link>
    </p>
  </div>
);
