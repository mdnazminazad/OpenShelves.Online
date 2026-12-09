import { assetUrl } from '../lib/apiOrigin';
import { Link } from '../lib/router';
import { AVAILABILITY_LABEL, BookGrid, Cover, FORMAT_LABEL, LEVEL_LABEL, money } from './components';
import type { PublicBook } from './types';

/**
 * The book page. The public site and the admin's "Preview" both render this component with the
 * same data shape, so a preview is exactly what visitors get.
 */
export function BookDetailView({ book, related }: { book: PublicBook; related: PublicBook[] }) {
  const price = money(book.price, book.currency);
  const comingSoon = book.status === 'coming_soon';
  const buyLinks = book.links.filter((l) => l.kind === 'buy');
  const otherLinks = book.links.filter((l) => l.kind !== 'buy');
  const canBuy = !comingSoon && book.availability !== 'unavailable' && book.availability !== 'out_of_stock';
  const facts: Array<[string, React.ReactNode]> = [
    ['Publisher', book.publisher],
    ['Published', book.publishedYear],
    ['Language', book.language],
    ['Pages', book.pages],
    ['ISBN', book.isbn],
    ['Reading level', book.readingLevel ? LEVEL_LABEL[book.readingLevel] : null],
    ['Formats', book.formats.length ? book.formats.map((f) => FORMAT_LABEL[f]).join(', ') : null],
    [
      'Category',
      book.category ? (
        <Link to={`/library/category/${book.category.slug}`} className="underline hover:text-[#6e6e73]">
          {book.category.name}
        </Link>
      ) : null,
    ],
  ];

  return (
    <article itemScope itemType="https://schema.org/Book">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,26rem)_1fr] lg:gap-16">
        <div className="mx-auto w-full max-w-xs lg:sticky lg:top-24 lg:max-w-none lg:self-start">
          <Cover book={{ ...book, thumbUrl: book.coverUrl ?? book.thumbUrl }} priority />
        </div>

        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs font-medium">
            {comingSoon && <span className="rounded-full bg-[#1d1d1f] px-3 py-1 text-white">Coming soon</span>}
            {!comingSoon && <span className={`rounded-full px-3 py-1 ${book.availability === 'available' ? 'bg-[#dff3e4] text-[#14532d]' : 'bg-[#fdf0d0] text-[#7a4a00]'}`}>{AVAILABILITY_LABEL[book.availability]}</span>}
            {book.featured && <span className="rounded-full bg-white px-3 py-1 shadow-sm">Featured</span>}
            {book.formats.map((f) => (
              <span key={f} className="rounded-full border border-[#d2d2d7] px-3 py-1">
                {FORMAT_LABEL[f]}
              </span>
            ))}
          </div>

          <h1 itemProp="name" className="text-4xl font-medium leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl">
            {book.title}
          </h1>
          {book.authors.length > 0 && (
            <p className="mt-3 text-lg text-[#3a3a3c]">
              by{' '}
              {book.authors.map((a, i) => (
                <span key={a.name} itemProp="author">
                  {i > 0 && ', '}
                  {a.slug ? (
                    <Link to={`/library/author/${a.slug}`} className="font-medium underline decoration-[#1d1d1f]/30 underline-offset-4 hover:decoration-[#1d1d1f]">
                      {a.name}
                    </Link>
                  ) : (
                    a.name
                  )}
                </span>
              ))}
            </p>
          )}
          {book.shortDescription && <p className="mt-5 max-w-2xl text-lg leading-snug text-[#3a3a3c]">{book.shortDescription}</p>}

          <div className="mt-7 flex flex-wrap items-center gap-3">
            {price && (
              <span className="mr-2 text-2xl font-semibold tracking-tight" aria-label={`Price ${price}`}>
                {price}
              </span>
            )}
            {canBuy &&
              buyLinks.map((l) => (
                <a key={l.url + l.label} href={l.url} target="_blank" rel="noopener noreferrer sponsored" className="rounded-full bg-[#1d1d1f] px-6 py-3 text-[15px] font-medium text-white hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a58ca]">
                  {l.label}
                </a>
              ))}
            <a href="/#pricing" className="rounded-full border border-[#1d1d1f]/20 bg-white px-6 py-3 text-[15px] font-medium hover:bg-[#f5f5f7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a58ca]">
              {comingSoon ? 'Join the club for first access' : 'Add to your monthly box'}
            </a>
            {otherLinks.map((l) => (
              <a key={l.url + l.label} href={l.url} target="_blank" rel="noopener noreferrer" className="rounded-full px-4 py-3 text-[15px] font-medium underline underline-offset-4 hover:text-[#6e6e73]">
                {l.label} ↗
              </a>
            ))}
          </div>

          {book.files.length > 0 && (
            <section aria-labelledby="samples" className="mt-8 rounded-2xl bg-white p-5">
              <h2 id="samples" className="text-base font-semibold">
                Try a sample
              </h2>
              <ul className="mt-3 space-y-3">
                {book.files.map((f) => (
                  <li key={f.id} className="flex flex-col gap-2">
                    {f.kind === 'pdf' ? (
                      <a href={assetUrl(f.url)!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-[15px] font-medium underline underline-offset-4 hover:text-[#6e6e73]">
                        <span aria-hidden="true">📄</span> {f.label} (PDF)
                      </a>
                    ) : (
                      <>
                        <span className="text-[15px] font-medium">
                          <span aria-hidden="true">🎧</span> {f.label}
                        </span>
                        <audio controls preload="none" src={assetUrl(f.url)!} className="w-full max-w-md">
                          Your browser can’t play this audio.
                        </audio>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {book.description && (
            <section aria-labelledby="about" className="mt-10">
              <h2 id="about" className="text-xl font-semibold tracking-tight">
                About this book
              </h2>
              <div itemProp="description" className="mt-3 max-w-2xl space-y-4 text-[17px] leading-relaxed text-[#2c2c2e]">
                {book.description.split(/\n{2,}/).map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            </section>
          )}

          <section aria-labelledby="details" className="mt-10">
            <h2 id="details" className="text-xl font-semibold tracking-tight">
              Details
            </h2>
            <dl className="mt-3 grid max-w-2xl grid-cols-[auto_1fr] gap-x-8 gap-y-2.5 text-[15px]">
              {facts
                .filter(([, v]) => v !== null && v !== '')
                .map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-[#6e6e73]">{k}</dt>
                    <dd className="font-medium">{v}</dd>
                  </div>
                ))}
            </dl>
            {book.tags.length > 0 && (
              <ul className="mt-5 flex flex-wrap gap-2" aria-label="Tags">
                {book.tags.map((t) => (
                  <li key={t.slug}>
                    <Link to={`/library/tag/${t.slug}`} className="rounded-full border border-[#d2d2d7] bg-white px-3 py-1.5 text-sm hover:bg-[#f5f5f7]">
                      #{t.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {related.length > 0 && (
        <section aria-labelledby="related" className="mt-20 border-t border-[#1d1d1f]/10 pt-10">
          <h2 id="related" className="mb-6 text-2xl font-medium tracking-tight">
            You might also like
          </h2>
          <BookGrid books={related} />
        </section>
      )}
    </article>
  );
}
