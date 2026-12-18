import { useEffect } from 'react';
import { get } from '../api';
import { Card, EmptyState, ErrorNotice, Loading, PageHeader, useLoad } from '../ui';
import { Link, useQueryState } from '../router';

interface Analytics {
  days: 7 | 30;
  totals: { views: number; searches: number; zeroResultSearches: number };
  topBooks: Array<{ id: string; title: string; views: number }>;
  topComics: Array<{ id: string; title: string; views: number }>;
  searches: Array<{ query: string; scope: 'books' | 'comics'; times: number; results: number }>;
  zeroResults: Array<{ query: string; scope: 'books' | 'comics'; times: number }>;
  completion: Array<{ id: string; title: string; issue: string | null; series: string | null; pages: number; readers: number; completed: number; rate: number; avgPage: number }>;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

function Bars({ rows, to }: { rows: Array<{ id: string; title: string; views: number }>; to: (id: string) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.views));
  if (rows.length === 0) return <p className="text-sm text-[var(--a-ink2)]">No views yet in this period.</p>;
  return (
    <ol className="space-y-2">
      {rows.map((r, i) => (
        <li key={r.id}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <Link to={to(r.id)} className="min-w-0 truncate underline-offset-4 hover:underline">
              {i + 1}. {r.title}
            </Link>
            <span className="tabular-nums text-[var(--a-ink2)]">{r.views.toLocaleString()} views</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--a-sunk)]" aria-hidden="true">
            <div className="h-full adm-fill" style={{ width: `${(r.views / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** What readers look at, what they search for (and do not find), and how far they get through each comic */
export function AnalyticsPage() {
  const [params, setParams] = useQueryState();
  const days = params.get('days') === '30' ? 30 : 7;
  useEffect(() => {
    document.title = 'Analytics · OpenShelves Admin';
  }, []);
  const { data, error, loading, reload } = useLoad(() => get<Analytics>('/analytics', { days }), [days]);
  return (
    <>
      <PageHeader
        title="Analytics"
        description="Views are counted once per visitor per half hour. Searches are what readers typed in the library and comics search boxes."
        actions={
          <div role="tablist" aria-label="Period" className="inline-flex rounded-full bg-[var(--a-sunk)] p-1 text-sm font-medium">
            {([7, 30] as const).map((d) => (
              <button key={d} role="tab" type="button" aria-selected={days === d} onClick={() => setParams({ days: d === 7 ? undefined : String(d) })} className={`cursor-pointer rounded-full px-5 py-1.5 ${days === d ? 'bg-white shadow-sm' : 'text-[var(--a-ink2)]'}`}>
                Last {d} days
              </button>
            ))}
          </div>
        }
      />
      {error ? <ErrorNotice error={error} onRetry={reload} /> : null}
      {loading && !data && <Loading />}
      {data && (
        <div className="space-y-6">
          <dl className="grid gap-3 sm:grid-cols-3">
            {[
              ['Page views', data.totals.views],
              ['Searches', data.totals.searches],
              ['Searches with no results', data.totals.zeroResultSearches],
            ].map(([k, v]) => (
              <div key={String(k)} className="rounded-2xl bg-white p-5 adm-clay-sm">
                <dt className="text-sm text-[var(--a-ink2)]">{k}</dt>
                <dd className="mt-1 text-3xl font-semibold tabular-nums">{Number(v).toLocaleString()}</dd>
              </div>
            ))}
          </dl>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 text-lg font-semibold">Most viewed books</h2>
              <Bars rows={data.topBooks} to={(id) => `/admin/books/${id}`} />
            </Card>
            <Card>
              <h2 className="mb-3 text-lg font-semibold">Most viewed comics</h2>
              <Bars rows={data.topComics} to={(id) => `/admin/comics/${id}`} />
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="text-lg font-semibold">Popular searches</h2>
              {data.searches.length === 0 ? (
                <p className="mt-2 text-sm text-[var(--a-ink2)]">No searches in this period.</p>
              ) : (
                <table className="mt-3 w-full text-left text-sm">
                  <caption className="sr-only">Most common searches</caption>
                  <thead className="text-[var(--a-ink2)]">
                    <tr>
                      <th scope="col" className="pb-2 font-medium">Search</th>
                      <th scope="col" className="pb-2 font-medium">In</th>
                      <th scope="col" className="pb-2 text-right font-medium">Times</th>
                      <th scope="col" className="pb-2 text-right font-medium">Results</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--a-line)]">
                    {data.searches.map((s) => (
                      <tr key={s.scope + s.query}>
                        <td className="py-2">{s.query}</td>
                        <td className="py-2 text-[var(--a-ink2)]">{s.scope === 'books' ? 'Library' : 'Comics'}</td>
                        <td className="py-2 text-right tabular-nums">{s.times}</td>
                        <td className="py-2 text-right tabular-nums">{s.results}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card>
              <h2 className="text-lg font-semibold">Searches with no results</h2>
              <p className="text-sm text-[var(--a-ink2)]">What readers looked for and did not find: ideas for what to add.</p>
              {data.zeroResults.length === 0 ? (
                <p className="mt-3 text-sm">Every search found something.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[var(--a-line)] text-sm">
                  {data.zeroResults.map((s) => (
                    <li key={s.scope + s.query} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0 truncate">
                        “{s.query}” <span className="text-[var(--a-ink2)]">in {s.scope === 'books' ? 'the library' : 'comics'}</span>
                      </span>
                      <span className="tabular-nums text-[var(--a-ink2)]">{s.times}×</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card>
            <h2 className="text-lg font-semibold">Comic completion by issue</h2>
            <p className="text-sm text-[var(--a-ink2)]">Of the readers who opened an issue in this period, how many reached the last page.</p>
            {data.completion.length === 0 ? (
              <EmptyState title="No reading yet">Reads appear here once readers open a comic.</EmptyState>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Completion rate per comic issue</caption>
                  <thead className="text-[var(--a-ink2)]">
                    <tr>
                      <th scope="col" className="pb-2 font-medium">Issue</th>
                      <th scope="col" className="pb-2 text-right font-medium">Readers</th>
                      <th scope="col" className="pb-2 text-right font-medium">Finished</th>
                      <th scope="col" className="pb-2 text-right font-medium">Avg. page</th>
                      <th scope="col" className="w-40 pb-2 font-medium">Completion</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--a-line)]">
                    {data.completion.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2">
                          <Link to={`/admin/comics/${c.id}`} className="underline-offset-4 hover:underline">
                            {c.series ? `${c.series} ` : ''}
                            {c.issue ? `#${c.issue} ` : ''}
                            {c.title}
                          </Link>
                        </td>
                        <td className="py-2 text-right tabular-nums">{c.readers}</td>
                        <td className="py-2 text-right tabular-nums">{c.completed}</td>
                        <td className="py-2 text-right tabular-nums">
                          {c.avgPage} / {c.pages}
                        </td>
                        <td className="py-2">
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--a-sunk)]" role="img" aria-label={`${pct(c.rate)} completed`}>
                              <div className="h-full adm-fill" style={{ width: pct(c.rate) }} />
                            </div>
                            <span className="w-10 text-right tabular-nums">{pct(c.rate)}</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
