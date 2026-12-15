import type { FastifyInstance } from 'fastify';
import { config } from './config.js';

/**
 * Server-side head for the single-page app. The website is rendered by JavaScript, so a crawler (or a link preview in a chat
 * app) that does not run it would see the same generic page for every address. Here, for each public page, the Node server
 * looks the page up through its own public API and writes the title, description, canonical link, social tags and structured
 * data into the HTML before it is sent, together with the page's real text and links (kept off-screen, and replaced the
 * moment the app starts). Nothing here changes what visitors see.
 */

export interface PageMeta {
  title: string;
  description: string;
  canonical: string;
  /** an absolute image address for link previews */
  image?: string;
  type?: 'website' | 'book';
  noindex?: boolean;
  jsonLd?: object[];
  /** HTML for the page's text, as plain headings, paragraphs and links */
  body?: string;
  /** keep the shell's own head and only add `noindex` (the admin, reader accounts, the comic reader) */
  onlyNoindex?: boolean;
  /** 404 for a page that does not exist (the app still shows its own "not found") */
  status?: number;
}

type Json = Record<string, any>;

const SITE = 'OpenShelves';
const base = () => config.APP_URL.replace(/\/$/, '');
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const plain = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const clip = (s: unknown, max = 160) => {
  const t = plain(s);
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
};
const abs = (u: string | null | undefined) => (u ? (/^https?:/.test(u) ? u : `${base()}${u}`) : undefined);
const DEFAULT_IMAGE = () => `${base()}/og-image.png`;
const link = (href: string, text: string) => `<a href="${esc(base() + href)}">${esc(text)}</a>`;
const crumbs = (items: Array<{ name: string; path: string }>) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: `${base()}${it.path}` })),
});
const itemList = (items: Array<{ name: string; path: string }>) => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, url: `${base()}${it.path}` })),
});

const AVAILABILITY: Record<string, string> = {
  available: 'https://schema.org/InStock',
  out_of_stock: 'https://schema.org/OutOfStock',
  preorder: 'https://schema.org/PreOrder',
  coming_soon: 'https://schema.org/PreOrder',
  unavailable: 'https://schema.org/Discontinued',
};

// ───────────────────────── pages ─────────────────────────

export function bookMeta(book: Json): PageMeta {
  const authors: Array<{ name: string; slug: string | null }> = book.authors ?? [];
  const url = `${base()}/books/${book.slug}`;
  const title = book.metaTitle || `${book.title}${authors.length ? ` by ${authors.map((a) => a.name).join(', ')}` : ''} · ${SITE}`;
  const description = clip(book.metaDescription || book.shortDescription || book.description) || `${book.title} on ${SITE}.`;
  const buy = (book.links ?? []).find((l: Json) => l.kind === 'buy');
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Book',
    '@id': url,
    url,
    name: book.title,
    description: clip(book.description || book.shortDescription, 500) || undefined,
    image: abs(book.coverUrl),
    author: authors.map((a) => ({ '@type': 'Person', name: a.name, ...(a.slug ? { url: `${base()}/library/author/${a.slug}` } : {}) })),
    isbn: book.isbn ?? undefined,
    numberOfPages: book.pages ?? undefined,
    inLanguage: book.language,
    publisher: book.publisher ? { '@type': 'Organization', name: book.publisher } : undefined,
    datePublished: book.publishedYear ? String(book.publishedYear) : undefined,
    genre: book.category?.name,
    keywords: book.tags?.length ? book.tags.map((t: Json) => t.name).join(', ') : undefined,
    offers: book.price !== null && book.price !== undefined ? { '@type': 'Offer', price: book.price, priceCurrency: book.currency, availability: AVAILABILITY[book.availability], url: buy?.url ?? url } : undefined,
  };
  return {
    title,
    description,
    canonical: url,
    image: abs(book.coverUrl),
    type: 'book',
    jsonLd: [ld, crumbs([{ name: 'Library', path: '/library' }, ...(book.category ? [{ name: book.category.name, path: `/library/category/${book.category.slug}` }] : []), { name: book.title, path: `/books/${book.slug}` }])],
    body:
      `<article><h1>${esc(book.title)}</h1>` +
      (authors.length ? `<p>By ${authors.map((a) => (a.slug ? link(`/library/author/${a.slug}`, a.name) : esc(a.name))).join(', ')}</p>` : '') +
      (book.description || book.shortDescription ? `<p>${esc(plain(book.description || book.shortDescription).slice(0, 1500))}</p>` : '') +
      `<ul>${book.category ? `<li>Category: ${link(`/library/category/${book.category.slug}`, book.category.name)}</li>` : ''}${(book.tags ?? []).map((t: Json) => `<li>${link(`/library/tag/${t.slug}`, `#${t.name}`)}</li>`).join('')}</ul></article>`,
  };
}

/** a list of books (the library, a category, an author, a tag) */
export function bookListMeta(listing: Json, path: string, page: number, noindex: boolean): PageMeta {
  const ctx = listing.context as { type: string; name: string; description: string | null } | null;
  const label = ctx ? (ctx.type === 'author' ? `Books by ${ctx.name}` : ctx.type === 'tag' ? `#${ctx.name} books` : `${ctx.name} books`) : 'Browse the library';
  const title = `${label}${page > 1 ? ` (page ${page})` : ''} · ${SITE}`;
  const description = clip(ctx?.description || (ctx ? `Every ${ctx.type === 'author' ? `book by ${ctx.name}` : `${ctx.name} book`} in the ${SITE} library, with descriptions and where to get them.` : `Browse every title in the ${SITE} library: search by title, author or ISBN, or explore by category.`));
  const items = (listing.items as Json[]).map((b) => ({ name: b.title as string, path: `/books/${b.slug}` }));
  return {
    title,
    description,
    canonical: `${base()}${path}${page > 1 ? `?page=${page}` : ''}`,
    noindex,
    jsonLd: [...(ctx ? [crumbs([{ name: 'Library', path: '/library' }, { name: ctx.name, path }])] : []), ...(items.length ? [itemList(items)] : [])],
    body: `<h1>${esc(ctx ? label : 'The library')}</h1><p>${esc(description)}</p><ul>${(listing.items as Json[]).map((b) => `<li>${link(`/books/${b.slug}`, b.title)}${b.authors?.length ? ` by ${esc(b.authors.map((a: Json) => a.name).join(', '))}` : ''}</li>`).join('')}</ul>`,
  };
}

export function comicMeta(c: Json): PageMeta {
  const writers: Array<{ name: string; slug: string }> = c.credits?.writer ?? [];
  const artists: Array<{ name: string; slug: string }> = ['artist', 'penciler', 'inker', 'colorist', 'cover_artist'].flatMap((r) => c.credits?.[r] ?? []).filter((p: Json, i: number, all: Json[]) => all.findIndex((q) => q.slug === p.slug) === i);
  const url = `${base()}/comics/${c.slug}`;
  const month = c.publishedMonth ? new Date(2000, c.publishedMonth - 1, 1).toLocaleString('en', { month: 'long' }) : null;
  const title = c.metaTitle || `${c.title}${writers.length ? ` by ${writers.map((p) => p.name).join(', ')}` : ''}${c.issueNumber && !String(c.title).includes(c.issueNumber) ? ` (Issue ${c.issueNumber})` : ''} · ${SITE}`;
  const description = clip(c.metaDescription || c.synopsis || `Read ${c.title}${c.series ? `, from ${c.series.name}` : ''}${c.publisher ? `, published by ${c.publisher}` : ''}${c.publishedYear ? ` in ${month ? `${month} ` : ''}${c.publishedYear}` : ''}.`);
  const person = (p: Json) => ({ '@type': 'Person', name: p.name, url: `${base()}/comics/creator/${p.slug}` });
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Book',
    '@id': url,
    url,
    name: c.title,
    bookFormat: 'https://schema.org/GraphicNovel',
    description: clip(c.synopsis, 500) || undefined,
    image: abs(c.coverUrl),
    author: writers.map(person),
    illustrator: artists.map(person),
    publisher: c.publisher ? { '@type': 'Organization', name: c.publisher } : undefined,
    datePublished: c.publishedYear ? [String(c.publishedYear), c.publishedMonth ? String(c.publishedMonth).padStart(2, '0') : null].filter(Boolean).join('-') : undefined,
    numberOfPages: c.pageCount || undefined,
    inLanguage: c.language,
    genre: c.genre ?? undefined,
    keywords: c.tags?.length ? c.tags.map((t: Json) => t.name).join(', ') : undefined,
    isPartOf: c.series ? { '@type': 'BookSeries', name: c.series.name, url: `${base()}/comics/series/${c.series.slug}` } : undefined,
    copyrightHolder: c.copyrightHolder ? { '@type': 'Organization', name: c.copyrightHolder } : undefined,
    isAccessibleForFree: c.access === 'public' ? true : undefined,
  };
  return {
    title,
    description,
    canonical: url,
    image: abs(c.coverUrl),
    type: 'book',
    jsonLd: [ld, crumbs([{ name: 'Comics', path: '/comics' }, ...(c.series ? [{ name: c.series.name, path: `/comics/series/${c.series.slug}` }] : []), { name: c.title, path: `/comics/${c.slug}` }])],
    body:
      `<article><h1>${esc(c.title)}</h1>` +
      (c.series ? `<p>${link(`/comics/series/${c.series.slug}`, c.series.name)}${c.issueNumber ? ` #${esc(c.issueNumber)}` : ''}</p>` : '') +
      (writers.length ? `<p>Written by ${writers.map((p) => link(`/comics/creator/${p.slug}`, p.name)).join(', ')}</p>` : '') +
      (artists.length ? `<p>Art by ${artists.map((p) => link(`/comics/creator/${p.slug}`, p.name)).join(', ')}</p>` : '') +
      (c.synopsis ? `<p>${esc(plain(c.synopsis).slice(0, 1500))}</p>` : '') +
      `<p>${link(`/comics/${c.slug}/read`, 'Read now')}</p></article>`,
  };
}

/** a list of comics (the catalogue, a series, a person, a genre or tag) */
export function comicListMeta(heading: string, intro: string, items: Json[], path: string, page: number, noindex: boolean): PageMeta {
  return {
    title: `${heading}${page > 1 ? ` (page ${page})` : ''} · ${SITE}`,
    description: clip(intro),
    canonical: `${base()}${path}${page > 1 ? `?page=${page}` : ''}`,
    noindex,
    jsonLd: [...(path !== '/comics' ? [crumbs([{ name: 'Comics', path: '/comics' }, { name: heading, path }])] : []), ...(items.length ? [itemList(items.map((c) => ({ name: c.title as string, path: `/comics/${c.slug}` })))] : [])],
    body: `<h1>${esc(heading)}</h1><p>${esc(intro)}</p><ul>${items.map((c) => `<li>${link(`/comics/${c.slug}`, c.title)}${c.series ? ` (${esc(c.series.name)})` : ''}</li>`).join('')}</ul>`,
  };
}

// ───────────────────────── looking a page up ─────────────────────────

const LIST_SIZE = 24;
const notFound = (): PageMeta => ({ title: `Page not found · ${SITE}`, description: 'This page could not be found.', canonical: `${base()}/`, noindex: true, status: 404 });
const privatePage = (): PageMeta => ({ title: '', description: '', canonical: '', noindex: true, onlyNoindex: true });

/**
 * The meta for one request, or null for "send the app as it is" (an asset-like path or something with no page of its own).
 * Pages are looked up through the public API, so only what a visitor may see can ever end up in the HTML.
 */
export async function metaFor(app: FastifyInstance, pathname: string, search: URLSearchParams): Promise<PageMeta | null> {
  // only a real 404 from the API means "no such page"; any other failure (database down, timeout) must not turn a good page
  // into a 404 for search engines, so those serve the plain app shell instead
  const MISSING = Symbol('missing');
  const get = async (url: string): Promise<Json | typeof MISSING | null> => {
    const res = await app.inject({ method: 'GET', url });
    return res.statusCode === 200 ? (res.json() as Json) : res.statusCode === 404 ? MISSING : null;
  };
  const found = (d: Json | typeof MISSING | null): d is Json => d !== null && d !== MISSING;
  const page = Math.max(1, Number(search.get('page') ?? '1') || 1);
  const variant = Boolean(search.get('q')) || (search.get('sort') ?? 'newest') !== 'newest' || ['series', 'writer', 'artist', 'creator', 'publisher', 'genre', 'direction', 'tag', 'category'].some((k) => search.get(k));
  const slug = '([a-z0-9-]{1,300})';
  let m: RegExpMatchArray | null;

  if (pathname === '/') return { title: '', description: '', canonical: `${base()}/`, status: 200 }; // keeps index.html's own head; adds the canonical
  if (pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/account/') || /^\/comics\/[a-z0-9-]+\/read$/.test(pathname)) return privatePage();

  if (pathname === '/library') {
    const q = new URLSearchParams({ pageSize: String(LIST_SIZE), page: String(page) });
    for (const k of ['q', 'sort']) if (search.get(k)) q.set(k, search.get(k)!);
    const data = await get(`/api/v1/books?${q}`);
    return found(data) ? bookListMeta(data, '/library', page, variant) : data === MISSING ? notFound() : null;
  }
  if ((m = pathname.match(new RegExp(`^/library/(category|author|tag)/${slug}$`)))) {
    const data = await get(`/api/v1/books?${new URLSearchParams({ [m[1]!]: m[2]!, pageSize: String(LIST_SIZE), page: String(page) })}`);
    return found(data) ? bookListMeta(data, pathname, page, variant) : data === MISSING ? notFound() : null;
  }
  if ((m = pathname.match(new RegExp(`^/books/${slug}$`)))) {
    const data = await get(`/api/v1/books/${m[1]}`);
    return found(data) && data.book ? bookMeta(data.book) : data === MISSING ? notFound() : null;
  }

  if (pathname === '/comics') {
    const data = await get(`/api/v1/comics?${new URLSearchParams({ pageSize: String(LIST_SIZE), page: String(page) })}`);
    return found(data) ? comicListMeta('Read comics online', 'Read comics right here in a 3D book you can open and page through. Search by title, writer, artist or publisher.', data.items, '/comics', page, variant) : data === MISSING ? notFound() : null;
  }
  if ((m = pathname.match(new RegExp(`^/comics/series/${slug}$`)))) {
    const data = await get(`/api/v1/comics/series/${m[1]}`);
    return found(data) ? comicListMeta(`${data.series.name}: all ${data.series.issueCount} issues`, data.series.description || `Read every issue of ${data.series.name}, in order.`, data.items, pathname, 1, false) : data === MISSING ? notFound() : null;
  }
  if ((m = pathname.match(new RegExp(`^/comics/creator/${slug}$`)))) {
    const data = await get(`/api/v1/comics/creators/${m[1]}`);
    return found(data) ? comicListMeta(`Comics by ${data.creator.name}`, data.creator.bio || `Every comic by ${data.creator.name} on ${SITE}, as writer, artist and more.`, data.items, pathname, 1, false) : data === MISSING ? notFound() : null;
  }
  if ((m = pathname.match(new RegExp(`^/comics/(genre|tag)/${slug}$`)))) {
    const data = await get(`/api/v1/comics?${new URLSearchParams({ [m[1]!]: m[2]!, pageSize: String(LIST_SIZE), page: String(page) })}`);
    return found(data) ? comicListMeta(`${data.context?.name ?? m[2]} comics`, `Comics tagged ${data.context?.name ?? m[2]} on ${SITE}.`, data.items, pathname, page, variant) : data === MISSING ? notFound() : null;
  }
  if ((m = pathname.match(new RegExp(`^/comics/${slug}$`)))) {
    const data = await get(`/api/v1/comics/${m[1]}`);
    return found(data) ? comicMeta(data) : data === MISSING ? notFound() : null;
  }
  return null;
}

// ───────────────────────── writing it into index.html ─────────────────────────

const TAGS_TO_REPLACE = /<meta\s+(?:name|property)="(?:description|keywords|robots|og:title|og:description|og:type|og:image|og:image:width|og:image:height|og:image:alt|og:url|twitter:card|twitter:title|twitter:description|twitter:image)"[\s\S]*?\/?>/g;

const TAGS_ROBOTS = /<meta\s+name="robots"[\s\S]*?\/?>/g;

/** `</script>` or `<!--` inside JSON would end the tag early: escape every `<` */
export const jsonForScript = (x: unknown) => JSON.stringify(x).replace(/</g, '\\u003c');

export function injectHead(html: string, meta: PageMeta): string {
  // "/" keeps the hand-written head of index.html and only gains its canonical link
  if (meta.onlyNoindex) return html.replace(TAGS_ROBOTS, '').replace('</head>', '    <meta name="robots" content="noindex, follow" />\n  </head>');
  if (!meta.title) {
    return html.replace('</head>', `    <link rel="canonical" href="${esc(meta.canonical)}" />\n    <meta property="og:url" content="${esc(meta.canonical)}" />\n  </head>`);
  }
  const image = meta.image ?? DEFAULT_IMAGE();
  const social = meta.noindex
    ? ''
    : [
        `<meta property="og:site_name" content="${SITE}" />`,
        `<meta property="og:type" content="${meta.type ?? 'website'}" />`,
        `<meta property="og:title" content="${esc(meta.title)}" />`,
        `<meta property="og:description" content="${esc(meta.description)}" />`,
        `<meta property="og:url" content="${esc(meta.canonical)}" />`,
        `<meta property="og:image" content="${esc(image)}" />`,
        `<meta name="twitter:card" content="summary_large_image" />`,
        `<meta name="twitter:title" content="${esc(meta.title)}" />`,
        `<meta name="twitter:description" content="${esc(meta.description)}" />`,
        `<meta name="twitter:image" content="${esc(image)}" />`,
      ].join('\n    ');
  const head = [
    `<title>${esc(meta.title)}</title>`,
    `<meta name="description" content="${esc(meta.description)}" />`,
    meta.noindex ? `<meta name="robots" content="noindex, follow" />` : `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />`,
    `<link rel="canonical" href="${esc(meta.canonical)}" />`,
    social,
    ...(meta.jsonLd ?? []).map((x) => `<script type="application/ld+json">${jsonForScript(x)}</script>`),
  ]
    .filter(Boolean)
    .join('\n    ');
  let out = html.replace(/<title>[\s\S]*?<\/title>/, '').replace(TAGS_TO_REPLACE, '').replace('</head>', `    ${head}\n  </head>`);
  if (meta.body) out = out.replace('<div id="root"></div>', `<div id="root"><div data-seo-fallback style="position:absolute;left:-9999px;top:0;width:1px;height:1px;overflow:hidden">${meta.body}</div></div>`);
  return out;
}
