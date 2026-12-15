import { useEffect } from 'react';
import { API_ORIGIN, assetUrl } from '../lib/apiOrigin';
import type { PublicBook } from './types';

export interface Seo {
  title: string;
  description?: string;
  /** server-relative or absolute image URL */
  image?: string | null;
  path?: string;
  type?: 'website' | 'book';
  noindex?: boolean;
  jsonLd?: object | object[] | null;
}

const SITE = 'OpenShelves';

function setMeta(attr: 'name' | 'property', key: string, value: string | undefined) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!value) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', value);
}

const absolute = (url: string | null | undefined) => (url ? (/^https?:/.test(url) ? url : `${API_ORIGIN || window.location.origin}${url}`) : undefined);

/** Sets the page's title, description, canonical link, Open Graph / Twitter tags and structured data */
export function useSeo(seo: Seo) {
  const key = JSON.stringify(seo);
  useEffect(() => {
    const s = JSON.parse(key) as Seo;
    const url = `${window.location.origin}${s.path ?? window.location.pathname}`;
    // a page without its own picture (a list, the home page) is shared with the site's card
    const image = absolute(s.image) ?? `${window.location.origin}/og-image.png`;
    document.title = s.title;
    setMeta('name', 'description', s.description);
    setMeta('name', 'robots', s.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
    setMeta('property', 'og:title', s.title);
    setMeta('property', 'og:description', s.description);
    setMeta('property', 'og:type', s.type ?? 'website');
    setMeta('property', 'og:url', url);
    setMeta('property', 'og:site_name', SITE);
    setMeta('property', 'og:image', image);
    setMeta('name', 'twitter:card', 'summary_large_image');
    setMeta('name', 'twitter:title', s.title);
    setMeta('name', 'twitter:description', s.description);
    setMeta('name', 'twitter:image', image);
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = url;
    let ld = document.getElementById('seo-jsonld');
    if (s.jsonLd) {
      if (!ld) {
        ld = document.createElement('script');
        ld.id = 'seo-jsonld';
        ld.setAttribute('type', 'application/ld+json');
        document.head.appendChild(ld);
      }
      ld.textContent = JSON.stringify(s.jsonLd);
    } else ld?.remove();
  }, [key]);
}

/** short plain text for meta descriptions */
export const clip = (text: string | null | undefined, max = 160) => {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
};

const AVAILABILITY_LD: Record<PublicBook['availability'], string> = {
  available: 'https://schema.org/InStock',
  out_of_stock: 'https://schema.org/OutOfStock',
  preorder: 'https://schema.org/PreOrder',
  coming_soon: 'https://schema.org/PreOrder',
  unavailable: 'https://schema.org/Discontinued',
};

/** schema.org Book structured data, for rich results */
export function bookJsonLd(book: PublicBook) {
  const url = `${window.location.origin}/books/${book.slug}`;
  const buy = book.links.find((l) => l.kind === 'buy');
  return {
    '@context': 'https://schema.org',
    '@type': 'Book',
    '@id': url,
    url,
    name: book.title,
    description: clip(book.description || book.shortDescription, 500) || undefined,
    image: absolute(book.coverUrl),
    author: book.authors.map((a) => ({ '@type': 'Person', name: a.name, ...(a.slug ? { url: `${window.location.origin}/library/author/${a.slug}` } : {}) })),
    isbn: book.isbn ?? undefined,
    numberOfPages: book.pages ?? undefined,
    inLanguage: book.language,
    publisher: book.publisher ? { '@type': 'Organization', name: book.publisher } : undefined,
    datePublished: book.publishedYear ? String(book.publishedYear) : undefined,
    genre: book.category?.name,
    keywords: book.tags.length ? book.tags.map((t) => t.name).join(', ') : undefined,
    aggregateRating: book.rating ? { '@type': 'AggregateRating', ratingValue: book.rating, bestRating: 5, ratingCount: 1 } : undefined,
    offers:
      book.price !== null
        ? { '@type': 'Offer', price: book.price, priceCurrency: book.currency, availability: AVAILABILITY_LD[book.availability], url: buy?.url ?? url }
        : undefined,
  };
}

export const breadcrumbJsonLd = (items: Array<{ name: string; path: string }>) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: `${window.location.origin}${it.path}` })),
});

export { assetUrl };
