import { useEffect } from 'react';
import { assetUrl, get, type ActivityItem, type Book } from '../api';
import { useAuth } from '../auth';
import { Link, navigate } from '../router';
import { Badge, Button, Card, EmptyState, ErrorNotice, Loading, PageHeader, formatDate, formatDateTime, useLoad } from '../ui';

interface Dashboard {
  stats: {
    totalBooks: number;
    booksThisMonth: number;
    featuredBooks: number;
    publishedBooks: number;
    draftBooks: number;
    categories: number;
    authors: number;
    activeUsers: number;
  };
  recentAdditions: Book[];
  recentEdits: Book[];
  recentActivity: ActivityItem[];
}

export function DashboardPage() {
  const { user, can } = useAuth();
  const { data, error, loading, reload } = useLoad(() => get<Dashboard>('/dashboard'), []);
  useEffect(() => {
    document.title = 'Dashboard · OpenShelves Admin';
  }, []);

  const firstName = user?.name.split(' ')[0] ?? '';

  return (
    <>
      <PageHeader title={`Welcome back, ${firstName}`} description="Here is what is happening in the library." />
      {error ? <ErrorNotice error={error} onRetry={reload} /> : null}
      {loading && !data ? <Loading /> : null}
      {data && (
        <>
          <section aria-label="Overview" className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Stat label="Total books" value={data.stats.totalBooks} note={`${data.stats.publishedBooks} published · ${data.stats.draftBooks} drafts`} to="/admin/books" />
            <Stat label="Added this month" value={data.stats.booksThisMonth} to="/admin/books?sort=createdAt" />
            <Stat label="Featured books" value={data.stats.featuredBooks} to="/admin/books?featured=true" />
            <Stat label="Categories" value={data.stats.categories} to={can('taxonomy:read') ? '/admin/categories' : undefined} />
            <Stat label="Authors" value={data.stats.authors} to={can('taxonomy:read') ? '/admin/authors' : undefined} />
            <Stat label="Active users" value={data.stats.activeUsers} note="Signed in during the last 30 days" to={can('users:manage') ? '/admin/users' : undefined} />
          </section>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <Card aria-labelledby="quick-actions" className="lg:col-span-1">
              <h2 id="quick-actions" className="text-base font-semibold">
                Quick actions
              </h2>
              <div className="mt-3 flex flex-col gap-2">
                {can('books:create') && <Button onClick={() => navigate('/admin/books/new')}>Add a book</Button>}
                <Button variant="secondary" onClick={() => navigate('/admin/books')}>
                  Browse all books
                </Button>
                <Button variant="secondary" onClick={() => navigate('/admin/books?status=draft')}>
                  Review drafts
                </Button>
                {can('taxonomy:manage') && (
                  <Button variant="secondary" onClick={() => navigate('/admin/categories')}>
                    Manage categories
                  </Button>
                )}
                {can('users:manage') && (
                  <Button variant="secondary" onClick={() => navigate('/admin/users')}>
                    Invite a team member
                  </Button>
                )}
              </div>
            </Card>

            <BookList title="Recent additions" books={data.recentAdditions} when={(b) => `Added ${formatDate(b.createdAt)}`} />
            <BookList title="Recent edits" books={data.recentEdits} when={(b) => `${b.updatedByName ?? 'Someone'} · ${formatDate(b.updatedAt)}`} />
          </div>

          {can('activity:view') && (
            <Card aria-labelledby="recent-activity" className="mt-6">
              <div className="flex items-center justify-between">
                <h2 id="recent-activity" className="text-base font-semibold">
                  Recent activity
                </h2>
                <Link to="/admin/activity" className="text-sm text-[var(--a-jade-ink)] underline">
                  See everything
                </Link>
              </div>
              {data.recentActivity.length === 0 ? (
                <p className="mt-3 text-sm text-[var(--a-ink2)]">Nothing yet.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[var(--a-line)]">
                  {data.recentActivity.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm">
                      <span>
                        <span className="font-medium">{a.userName ?? 'System'}</span> <span className="text-[var(--a-ink)]">— {a.summary}</span>
                      </span>
                      <time dateTime={a.createdAt} className="text-xs text-[var(--a-ink2)]">
                        {formatDateTime(a.createdAt)}
                      </time>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}
    </>
  );
}

function Stat({ label, value, note, to }: { label: string; value: number; note?: string; to?: string }) {
  const body = (
    <>
      <p className="text-sm text-[var(--a-ink2)]">{label}</p>
      <p className="adm-num mt-1.5 text-[2.6rem] leading-none">{value.toLocaleString()}</p>
      {note && <p className="mt-1 text-xs text-[var(--a-ink2)]">{note}</p>}
    </>
  );
  const cls = 'block rounded-[26px] bg-white p-5 adm-clay-sm';
  return to ? (
    <Link to={to} className={`${cls} transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-[var(--a-jade-ink)]`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function BookList({ title, books, when }: { title: string; books: Book[]; when: (b: Book) => string }) {
  const id = title.replace(/\s/g, '-').toLowerCase();
  return (
    <Card aria-labelledby={id}>
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {books.length === 0 ? (
        <EmptyState title="Nothing here yet" />
      ) : (
        <ul className="mt-3 space-y-3">
          {books.map((b) => (
            <li key={b.id}>
              <Link to={`/admin/books/${b.id}`} className="flex items-center gap-3 rounded-xl p-1 hover:bg-[var(--a-sunk-soft)] focus-visible:outline-2 focus-visible:outline-[var(--a-jade-ink)]">
                {b.thumbUrl ? (
                  <img src={assetUrl(b.thumbUrl)!} alt="" className="h-14 w-11 flex-none rounded-md object-cover" />
                ) : (
                  <span className="h-14 w-11 flex-none rounded-md bg-[var(--a-sunk)]" aria-hidden="true" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{b.title}</span>
                  <span className="block truncate text-xs text-[var(--a-ink2)]">{when(b)}</span>
                </span>
                {b.status !== 'published' && <Badge tone="amber">{b.status}</Badge>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
