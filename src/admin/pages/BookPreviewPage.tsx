import { useEffect } from 'react';
import { get } from '../api';
import { useAuth } from '../auth';
import { BookDetailView } from '../../library/BookDetailView';
import { Breadcrumbs, LibraryLayout } from '../../library/components';
import type { PublicBook } from '../../library/types';
import { Link, navigate } from '../router';
import { Button, ErrorNotice, Loading, useLoad, useToast } from '../ui';

interface Preview {
  book: PublicBook;
  related: PublicBook[];
  visibility: string;
}

/**
 * Shows a book with the very same component, data shape and page layout the public site uses.
 * Links are switched off so nothing here navigates away by accident.
 */
export function BookPreviewPage({ id }: { id: string }) {
  const { can } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => get<Preview>(`/books/${id}/preview`), [id]);
  useEffect(() => {
    document.title = `Preview · ${data?.book.title ?? 'Book'} · OpenShelves Admin`;
  }, [data]);

  if (error) return <ErrorNotice error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const live = /^Visible/.test(data.visibility);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--a-ink)] px-5 py-3 text-sm text-white">
        <div>
          <p className="font-semibold">Preview</p>
          <p className="text-white/75">{data.visibility}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => navigate(`/admin/books/${id}`)}>
            Back to editing
          </Button>
          {can('books:read') && (
            <Link to="/admin/books" className="rounded-full px-4 py-2 text-white/85 underline">
              All books
            </Link>
          )}
          {live && (
            <a href={`/books/${data.book.slug}`} target="_blank" rel="noreferrer" className="rounded-full bg-white px-4 py-2 font-medium text-[var(--a-ink)]">
              Open public page ↗
            </a>
          )}
        </div>
      </div>
      {/* the public page, as visitors get it; links are inert here */}
      <div
        className="overflow-hidden rounded-3xl border border-[var(--a-line)]"
        onClickCapture={(e) => {
          const a = (e.target as HTMLElement).closest('a');
          if (a) {
            e.preventDefault();
            e.stopPropagation();
            toast('Links are switched off in the preview.', 'success');
          }
        }}
      >
        <LibraryLayout>
          <Breadcrumbs items={[{ name: 'Library', to: '/library' }, ...(data.book.category ? [{ name: data.book.category.name, to: `/library/category/${data.book.category.slug}` }] : []), { name: data.book.title }]} />
          <BookDetailView book={data.book} related={data.related} preview />
        </LibraryLayout>
      </div>
    </div>
  );
}
