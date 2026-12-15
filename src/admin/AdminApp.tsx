import { useEffect, useRef, useState, type ReactNode } from 'react';
import { get, type Book, type Permission } from './api';
import { AuthProvider, useAuth } from './auth';
import { ForgotPasswordPage, LoginPage, ResetPasswordPage, Brand } from './pages/AuthPages';
import { AccountPage } from './pages/AccountPage';
import { ActivityPage } from './pages/ActivityPage';
import { BookFormPage } from './pages/BookFormPage';
import { BookPreviewPage } from './pages/BookPreviewPage';
import { BooksPage } from './pages/BooksPage';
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

const NAV: Array<{ to: string; label: string; permission?: Permission; match: (p: string) => boolean }> = [
  { to: '/admin', label: 'Dashboard', match: (p) => p === '/admin' },
  { to: '/admin/books', label: 'Books', permission: 'books:read', match: (p) => p.startsWith('/admin/books') },
  { to: '/admin/comics', label: 'Comics', permission: 'comics:read', match: (p) => p.startsWith('/admin/comics') },
  { to: '/admin/featured', label: 'Featured order', permission: 'books:feature', match: (p) => p === '/admin/featured' },
  { to: '/admin/authors', label: 'Authors', permission: 'taxonomy:read', match: (p) => p === '/admin/authors' },
  { to: '/admin/categories', label: 'Categories', permission: 'taxonomy:read', match: (p) => p === '/admin/categories' },
  { to: '/admin/tags', label: 'Tags', permission: 'taxonomy:read', match: (p) => p === '/admin/tags' },
  { to: '/admin/homepage', label: 'Homepage', permission: 'homepage:edit', match: (p) => p === '/admin/homepage' },
  { to: '/admin/visuals', label: 'Homepage visuals', permission: 'visuals:edit', match: (p) => p === '/admin/visuals' },
  { to: '/admin/users', label: 'Staff', permission: 'users:manage', match: (p) => p === '/admin/users' },
  { to: '/admin/activity', label: 'Activity', permission: 'activity:view', match: (p) => p === '/admin/activity' },
  { to: '/admin/system', label: 'Error log', permission: 'settings:manage', match: (p) => p === '/admin/system' },
  { to: '/admin/settings', label: 'Settings', permission: 'settings:manage', match: (p) => p === '/admin/settings' },
  { to: '/admin/account', label: 'My account', match: (p) => p === '/admin/account' },
];

export default function AdminApp() {
  useEffect(() => {
    // the admin must never be indexed
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    document.documentElement.lang ||= 'en';
    return () => meta.remove();
  }, []);

  return (
    <AuthProvider>
      <ToastProvider>
        <Router />
      </ToastProvider>
    </AuthProvider>
  );
}

function Router() {
  const { path } = useLocation();
  const { state } = useAuth();

  if (path === '/admin/forgot-password') return <ForgotPasswordPage />;
  if (path === '/admin/reset-password') return <ResetPasswordPage />;
  if (state.status === 'loading') return <div className="grid min-h-screen place-items-center bg-[#f5f5f7]"><Loading label="Loading admin…" /></div>;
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
  else if (path === '/admin/account') page = <AccountPage />;
  else page = <NotFound />;

  return (
    <div className={`min-h-screen bg-[#f5f5f7] text-[#1d1d1f] ${user?.appEnv && user.appEnv !== 'production' ? 'pt-6' : ''}`}>
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-lg">
        Skip to content
      </a>

      <aside
        id="admin-nav"
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-[#e5e5ea] bg-white px-4 pb-5 transition-transform lg:translate-x-0',
          user?.appEnv && user.appEnv !== 'production' ? 'pt-11' : 'pt-5',
          menuOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <Link to="/admin" className="mb-6 px-2" aria-label="BookNest admin home">
          <Brand />
        </Link>
        <nav aria-label="Admin" className="flex-1">
          <ul className="space-y-1">
            {items.map((n) => (
              <li key={n.to}>
                <Link
                  to={n.to}
                  aria-current={n.match(path) ? 'page' : undefined}
                  className={cx(
                    'block rounded-xl px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-[#0a58ca]',
                    n.match(path) ? 'bg-[#1d1d1f] text-white' : 'text-[#3a3a3c] hover:bg-[#f5f5f7]',
                  )}
                >
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="border-t border-[#e5e5ea] pt-4">
          <p className="truncate px-2 text-sm font-medium">{user?.name}</p>
          <p className="truncate px-2 text-xs text-[#6e6e73]">{user?.roleLabel}</p>
          <div className="mt-3 flex gap-2 px-2">
            <Link to="/" className="text-xs text-[#0a58ca] underline">
              View site
            </Link>
            <button type="button" onClick={() => logout().then(() => navigate('/admin/login'))} className="cursor-pointer text-xs text-[#0a58ca] underline">
              Sign out
            </button>
          </div>
        </div>
      </aside>
      {menuOpen && <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden="true" />}

      {user?.appEnv && user.appEnv !== 'production' && (
        <div role="status" className="fixed inset-x-0 top-0 z-[150] bg-[#f5c542] px-3 py-1 text-center text-xs font-semibold uppercase tracking-wide text-[#3a2a00]">
          {user.appEnv === 'staging' ? 'Staging: a test copy. Changes here do not affect the live site.' : 'Development environment'}
        </div>
      )}
      <div className="lg:pl-64">
        <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-[#e5e5ea] bg-[#f5f5f7]/90 px-4 py-3 backdrop-blur sm:px-6">
          <button
            type="button"
            className="grid h-10 w-10 place-items-center rounded-xl border border-[#d2d2d7] bg-white lg:hidden"
            aria-label="Menu"
            aria-expanded={menuOpen}
            aria-controls="admin-nav"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
            </svg>
          </button>
          {can('books:read') ? <GlobalSearch /> : <div className="flex-1" />}
          {can('books:create') && (
            <Button className="hidden sm:inline-flex" onClick={() => navigate('/admin/books/new')}>
              Add book
            </Button>
          )}
        </div>
        <main id="admin-main" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-6 outline-none sm:px-6 sm:py-8">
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
        className="w-full max-w-xl rounded-full border border-[#d2d2d7] bg-white px-4 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-[#0a58ca]"
      />
      {open && term && (
        <div className="absolute left-0 top-full z-50 mt-2 w-full max-w-xl overflow-hidden rounded-2xl bg-white p-2 shadow-2xl ring-1 ring-black/5" aria-live="polite">
          {!result && <p className="px-3 py-2 text-sm text-[#6e6e73]">Searching…</p>}
          {empty && <p className="px-3 py-2 text-sm text-[#6e6e73]">Nothing found for “{term}”.</p>}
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
    <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">{title}</p>
    {children}
  </div>
);
const Row = ({ primary, secondary, onClick }: { primary: string; secondary?: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="flex w-full cursor-pointer flex-col rounded-xl px-3 py-2 text-left hover:bg-[#f5f5f7] focus-visible:bg-[#f5f5f7] focus-visible:outline-2 focus-visible:outline-[#0a58ca]">
    <span className="text-sm font-medium">{primary}</span>
    {secondary && <span className="text-xs text-[#6e6e73]">{secondary}</span>}
  </button>
);

const Forbidden = () => (
  <div role="alert" className="rounded-2xl bg-white p-8 text-center">
    <h1 className="text-xl font-semibold">You don’t have access to this page</h1>
    <p className="mt-1 text-sm text-[#6e6e73]">Ask a Super Admin if you need it.</p>
  </div>
);
const NotFound = () => (
  <div className="rounded-2xl bg-white p-8 text-center">
    <h1 className="text-xl font-semibold">Page not found</h1>
    <p className="mt-2 text-sm">
      <Link to="/admin" className="text-[#0a58ca] underline">
        Back to the dashboard
      </Link>
    </p>
  </div>
);
