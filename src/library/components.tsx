import type { ReactNode } from 'react';
import { assetUrl } from '../lib/apiOrigin';
import { Link } from '../lib/router';
import { NotifyForm } from './engage';
import { AudioSampleProvider } from './samples';
import type { PublicBook } from './types';

export const money = (price: number | null, currency: string) => {
  if (price === null) return null;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(price);
  } catch {
    return `${currency} ${price.toFixed(2)}`;
  }
};

export const AVAILABILITY_LABEL: Record<PublicBook['availability'], string> = {
  available: 'Available',
  out_of_stock: 'Out of stock',
  preorder: 'Pre-order',
  coming_soon: 'Coming soon',
  unavailable: 'Unavailable',
};

export const FORMAT_LABEL = { physical: 'Hardcover / print', ebook: 'eBook', audiobook: 'Audiobook' } as const;
export const LEVEL_LABEL = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' } as const;

export function Cover({ book, className = '', priority = false }: { book: Pick<PublicBook, 'title' | 'coverUrl' | 'thumbUrl'>; className?: string; priority?: boolean }) {
  const src = assetUrl(book.thumbUrl ?? book.coverUrl);
  return (
    <div className={`relative aspect-[3/4] overflow-hidden rounded-2xl bg-[#e9e6df] shadow-[0_14px_30px_rgba(0,0,0,0.12)] ${className}`}>
      {src ? (
        <img src={src} alt={`Cover of ${book.title}`} loading={priority ? 'eager' : 'lazy'} decoding="async" className="h-full w-full object-cover" />
      ) : (
        <div className="grid h-full w-full place-items-center p-4 text-center text-lg font-semibold text-[#1c4238]/70">{book.title}</div>
      )}
    </div>
  );
}

export function BookCard({ book }: { book: PublicBook }) {
  const price = money(book.price, book.currency);
  return (
    <article className="group">
      <Link to={`/books/${book.slug}`} className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0a58ca]">
        <div className="relative">
          <Cover book={book} className="transition-transform duration-300 group-hover:-translate-y-1" />
          {book.status === 'coming_soon' && <span className="absolute left-3 top-3 rounded-full bg-[#1c4238] px-2.5 py-1 text-[11px] font-medium text-white">Coming soon</span>}
          {book.featured && book.status !== 'coming_soon' && <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-medium text-[#1c4238] shadow-sm">Featured</span>}
        </div>
        <h3 className="mt-3 text-[15px] font-semibold leading-snug tracking-tight text-[#1c4238]">{book.title}</h3>
      </Link>
      <p className="mt-0.5 text-[13px] text-[#6e6e73]">
        {book.authors.map((a, i) => (
          <span key={a.name}>
            {i > 0 && ', '}
            {a.slug ? (
              <Link to={`/library/author/${a.slug}`} className="hover:text-[#1c4238] hover:underline">
                {a.name}
              </Link>
            ) : (
              a.name
            )}
          </span>
        ))}
      </p>
      {book.shortDescription && <p className="mt-1.5 line-clamp-2 text-[13px] leading-snug text-[#3a3a3c]">{book.shortDescription}</p>}
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[12px] text-[#6e6e73]">
        {book.category && (
          <Link to={`/library/category/${book.category.slug}`} className="hover:text-[#1c4238] hover:underline">
            {book.category.name}
          </Link>
        )}
        {price && <span className="font-medium text-[#1c4238]">{price}</span>}
      </p>
    </article>
  );
}

export function BookGrid({ books }: { books: PublicBook[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-9 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {books.map((b) => (
        <li key={b.id}>
          <BookCard book={b} />
        </li>
      ))}
    </ul>
  );
}

/** Page links, so every page has its own URL that search engines can follow */
export function Pagination({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  const nums = Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1);
  const item = 'grid h-10 min-w-10 place-items-center rounded-full px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-[#0a58ca]';
  return (
    <nav aria-label="Pagination" className="mt-12 flex flex-wrap items-center justify-center gap-2">
      {page > 1 && (
        <Link to={href(page - 1)} rel="prev" className={`${item} border border-[#d2d2d7] bg-white hover:bg-[#f5f5f7]`}>
          ← Previous
        </Link>
      )}
      {nums.map((n, i) => (
        <span key={n} className="contents">
          {i > 0 && n - nums[i - 1]! > 1 && <span aria-hidden="true">…</span>}
          <Link to={href(n)} aria-current={n === page ? 'page' : undefined} aria-label={`Page ${n}`} className={`${item} ${n === page ? 'bg-[#1c4238] text-white' : 'border border-[#d2d2d7] bg-white hover:bg-[#f5f5f7]'}`}>
            {n}
          </Link>
        </span>
      ))}
      {page < pages && (
        <Link to={href(page + 1)} rel="next" className={`${item} border border-[#d2d2d7] bg-white hover:bg-[#f5f5f7]`}>
          Next →
        </Link>
      )}
    </nav>
  );
}

export function LibraryLayout({ children }: { children: ReactNode }) {
  return (
    <AudioSampleProvider>
    <div className="min-h-screen bg-[#f5f5f7] text-[#1c4238]">
      <a href="#library-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-lg">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-[#1c4238]/10 bg-[#f5f5f7]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[90rem] items-center justify-between gap-4 px-4 py-3 sm:px-8 lg:px-16">
          <a href="/" className="flex items-center gap-2.5" aria-label="OpenShelves home">
            <img src="/brand/logo-mark.png" alt="" width={33} height={40} className="h-10 w-auto" />
            <img src="/brand/wordmark.png" alt="" width={103} height={18} className="h-[18px] w-auto" />
          </a>
          <nav aria-label="Main" className="flex items-center gap-5 text-[15px] font-medium">
            <a href="/" className="hidden hover:text-[#6e6e73] sm:block">
              Home
            </a>
            <Link to="/library" className="hover:text-[#6e6e73]">
              Library
            </Link>
            <Link to="/comics" className="hover:text-[#6e6e73]">
              Comics
            </Link>
            <Link to="/collections" className="hover:text-[#6e6e73]">
              Collections
            </Link>
            <Link to="/shelf" className="hover:text-[#6e6e73]">
              My Shelf
            </Link>
            <a href="/#pricing" className="rounded-full bg-[#1c4238] px-4 py-2 text-sm text-white hover:bg-[#12302a]">
              Start your box
            </a>
          </nav>
        </div>
      </header>
      <main id="library-main" tabIndex={-1} className="mx-auto max-w-[90rem] px-4 pb-24 pt-8 outline-none sm:px-8 lg:px-16">
        {children}
      </main>
      <footer className="border-t border-[#1c4238]/10 bg-white/50 py-10 text-center text-sm text-[#6e6e73]">
        <div className="mx-auto mb-8 max-w-xl px-4 text-left">
          <NotifyForm target={{ newsletter: true }} heading="Get OpenShelves news" blurb="New arrivals and comic drops, only when there is something worth telling." button="Subscribe" />
        </div>
        <p>
          © {new Date().getFullYear()} OpenShelves ·{' '}
          <a href="/" className="underline">
            Back to the home page
          </a>
        </p>
      </footer>
    </div>
    </AudioSampleProvider>
  );
}

export function Breadcrumbs({ items }: { items: Array<{ name: string; to?: string }> }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-5 text-sm text-[#6e6e73]">
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((it, i) => (
          <li key={it.name} className="flex items-center gap-1.5">
            {i > 0 && <span aria-hidden="true">/</span>}
            {it.to ? (
              <Link to={it.to} className="hover:text-[#1c4238] hover:underline">
                {it.name}
              </Link>
            ) : (
              <span aria-current="page" className="text-[#1c4238]">
                {it.name}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
