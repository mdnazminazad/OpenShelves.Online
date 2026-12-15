import { assetUrl } from '../lib/apiOrigin';
import { breadcrumbJsonLd, clip, useSeo } from '../library/seo';
import { monthName, type ComicDetail } from './api';

export { breadcrumbJsonLd, clip, useSeo };

const MONTH_NUM = (m: number | null) => (m ? String(m).padStart(2, '0') : null);

/** schema.org structured data for a comic: a Book in the GraphicNovel format, with its writers, artists and publisher */
export function comicJsonLd(c: ComicDetail) {
  const origin = window.location.origin;
  const url = `${origin}/comics/${c.slug}`;
  const person = (p: { name: string; slug: string }) => ({ '@type': 'Person', name: p.name, url: `${origin}/comics/creator/${p.slug}` });
  const artists = [...c.credits.artist, ...c.credits.penciler, ...c.credits.inker, ...c.credits.colorist, ...c.credits.cover_artist].filter((p, i, all) => all.findIndex((q) => q.slug === p.slug) === i);
  const date = c.publishedYear ? [String(c.publishedYear), MONTH_NUM(c.publishedMonth)].filter(Boolean).join('-') : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Book',
    '@id': url,
    url,
    name: c.title,
    bookFormat: 'https://schema.org/GraphicNovel',
    description: clip(c.synopsis, 500) || undefined,
    image: c.coverUrl ? (assetUrl(c.coverUrl) ?? undefined) : undefined,
    author: c.credits.writer.map(person),
    illustrator: artists.map(person),
    publisher: c.publisher ? { '@type': 'Organization', name: c.publisher } : undefined,
    datePublished: date,
    numberOfPages: c.pageCount || undefined,
    inLanguage: c.language,
    genre: c.genre ?? undefined,
    keywords: c.tags.length ? c.tags.map((t) => t.name).join(', ') : undefined,
    isPartOf: c.series ? { '@type': 'BookSeries', name: c.series.name, url: `${origin}/comics/series/${c.series.slug}` } : undefined,
    position: c.issueNumber && /^\d+$/.test(c.issueNumber) ? Number(c.issueNumber) : undefined,
    copyrightHolder: c.copyrightHolder ? { '@type': 'Organization', name: c.copyrightHolder } : undefined,
    isAccessibleForFree: c.access === 'public' ? true : undefined,
  };
}

export const comicMeta = (c: ComicDetail) => {
  const writers = c.credits.writer.map((p) => p.name).join(', ');
  const title = c.metaTitle || `${c.title}${writers ? ` by ${writers}` : ''}${c.issueNumber && !c.title.includes(c.issueNumber) ? ` (Issue ${c.issueNumber})` : ''} · OpenShelves`;
  const description = clip(c.metaDescription || c.synopsis || `Read ${c.title}${c.series ? `, from ${c.series.name}` : ''}${c.publisher ? `, published by ${c.publisher}` : ''}${c.publishedYear ? ` in ${monthName(c.publishedMonth) ? `${monthName(c.publishedMonth)} ` : ''}${c.publishedYear}` : ''}.`);
  return { title, description };
};
