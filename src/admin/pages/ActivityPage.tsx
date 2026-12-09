import { useEffect } from 'react';
import { get, type ActivityItem, type Paged } from '../api';
import { useQueryState } from '../router';
import { EmptyState, ErrorNotice, Loading, PageHeader, Pager, SelectInput, formatDateTime, useLoad } from '../ui';

const PAGE_SIZE = 25;

export function ActivityPage() {
  const [params, setParams] = useQueryState();
  const entityType = params.get('entityType') ?? '';
  const page = Number(params.get('page') ?? '1') || 1;
  const list = useLoad(() => get<Paged<ActivityItem>>('/activity', { entityType, page, pageSize: PAGE_SIZE }), [entityType, page]);

  useEffect(() => {
    document.title = 'Activity · BookNest Admin';
  }, []);

  return (
    <>
      <PageHeader title="Activity" description="A record of who changed what. Entries are append-only." />
      <div className="mb-4 max-w-xs">
        <SelectInput label="Show" value={entityType} onChange={(e) => setParams({ entityType: e.target.value || undefined, page: undefined })}>
          <option value="">Everything</option>
          <option value="book">Books</option>
          <option value="author">Authors</option>
          <option value="category">Categories</option>
          <option value="media">Images</option>
          <option value="user">Accounts and sign-ins</option>
        </SelectInput>
      </div>
      {list.error ? <ErrorNotice error={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.data ? <Loading /> : null}
      {list.data && list.data.items.length === 0 && <EmptyState title="No activity yet" />}
      {list.data && list.data.items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(29,29,31,0.05)]">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <caption className="sr-only">Activity log</caption>
              <thead className="border-b border-[#f0f0f2] text-xs uppercase tracking-wide text-[#6e6e73]">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">When</th>
                  <th scope="col" className="px-4 py-3 font-medium">Who</th>
                  <th scope="col" className="px-4 py-3 font-medium">What</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f0f2]">
                {list.data.items.map((a) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-[#6e6e73]">
                      <time dateTime={a.createdAt}>{formatDateTime(a.createdAt)}</time>
                    </td>
                    <td className="px-4 py-3 font-medium">{a.userName ?? 'System'}</td>
                    <td className="px-4 py-3">{a.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={(p) => setParams({ page: p > 1 ? String(p) : undefined })} />
        </>
      )}
    </>
  );
}
