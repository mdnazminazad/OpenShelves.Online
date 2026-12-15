# SEO guide for OpenShelves

What the site already does for search engines, and the few things only you (the owner) can do. Nobody can promise a
ranking, but this removes every technical reason not to rank and tells Google exactly what each page is.

## What is built in

| Area | What it does |
| --- | --- |
| `robots.txt` | Lets crawlers in everywhere except `/admin`, `/account`, the comic reader and the private API. `/api/v1/` is **deliberately open**: the pages load their data from it, and Google needs that to render them. Raw API answers carry `X-Robots-Tag: noindex`, so they never show up as results. |
| `sitemap.xml` | The home page, library, comics, every published book and comic (with its cover for image search and a last-changed date), and every category, tag, author, series and creator page that has something on it. Drafts, private comics and empty list pages are never listed. |
| Page head | Each page has its own title, description, canonical link, Open Graph and Twitter card, and structured data (Book, BookSeries, BreadcrumbList, ItemList, FAQPage, Organization, WebSite with site search). |
| Server-written HTML | On the Node server (one-hosting) these tags and the page's real text and links are written into the HTML before it is sent, so crawlers and link previews do not depend on running JavaScript. A book or comic that does not exist, or is a draft, is answered with a real **404**. |
| One address per page | `www` goes to the bare domain, a trailing slash is removed, filters and sorting (`?q=`, `?sort=`) are `noindex`, and tracking parameters never change the canonical link. |
| Link previews | `og-image.png` (1200x630) is the card shown when the site is shared; books and comics use their own cover. |
| Speed | The home page's 3D code is its own bundle: someone landing on a book or comic downloads about 190 kB instead of 1 MB. Static hosting gets compression and long-lived caching from `.htaccess`. |
| Mobile and install | `site.webmanifest`, app icons and a theme colour. |
| `llms.txt` | A short, plain description of the site for AI assistants and answer engines. |

Static hosting (FTP, Apache) serves the same page for every address and fills in the head in the browser. Google runs
JavaScript, so it still sees the right title and data, but the **Node one-hosting setup is better for SEO**: the head
is in the HTML itself.

## Do these once (about 20 minutes)

1. **Set the real address.** In the server's `.env`: `APP_URL=https://openshelves.online`. The sitemap, canonical links and
   social cards use it.
2. **Deploy**, then open `https://openshelves.online/robots.txt` and `https://openshelves.online/sitemap.xml` and check they load.
   On static hosting run `npm run sitemap` (in `server/`) first so the sitemap lists your books.
3. **Google Search Console** (<https://search.google.com/search-console>): add the property `https://openshelves.online`,
   verify it (the DNS TXT record is the most reliable; it covers www and https too), then *Sitemaps* → add `sitemap.xml`.
   Then use *URL inspection* → *Request indexing* on the home page, `/library` and `/comics`.
4. **Bing Webmaster Tools** (<https://www.bing.com/webmasters>): *Import from Google Search Console*, one click.
   Bing also feeds DuckDuckGo, Yahoo and several AI assistants.
5. **Google Business Profile** only if you have a physical address that customers can visit. Skip it otherwise.

## What actually moves rankings from here

* **Write real descriptions.** Every book and comic needs a description of 2 or more sentences in the admin (the *Meta
  title* and *Meta description* fields are in the SEO box of each form; aim for under 60 and 160 characters). Thin or
  copied descriptions rank poorly. The library page and the home page text are also yours to edit.
* **Publish steadily.** A site that adds books and comics regularly gets crawled more often. The sitemap updates on its own
  (on the Node server); on static hosting re-run `npm run sitemap` before each deploy.
* **Get links.** Backlinks are the strongest ranking signal and cannot be built in code: reading-list posts, book
  bloggers and communities, social profiles linking to the site, publishers and authors linking to their page.
* **Keep it fast.** After deploying, run <https://pagespeed.web.dev> on the home page and a book page. If the numbers
  slip, the 3D scenes on the home page are the first thing to look at.
* **Use the same name everywhere.** "OpenShelves" with the same logo and description on every profile helps Google
  connect them to the site (the Organization data already names it).
* **Watch Search Console.** *Pages* shows what is indexed and why something is not; *Performance* shows which searches
  bring people. Expect the first pages to appear within days and rankings to build over weeks, not hours.

## Faster discovery (optional)

IndexNow tells Bing and others the moment a page changes: create a key file at `/<key>.txt` containing the key and send
`https://api.indexnow.org/indexnow?url=<page>&key=<key>`. Google does not use it; use *Request indexing* there.

## When something looks wrong

| Symptom | Likely cause |
| --- | --- |
| Search Console: "Blocked by robots.txt" for `/api/...` | Only the private API paths are blocked; that is intended. If *covers* are blocked, check `robots.txt` was not replaced by an older copy. |
| "Duplicate, Google chose different canonical" | The same page was reachable at another address (www, http, a trailing slash). Check the redirects work: `curl -I http://www.openshelves.online/`. |
| Pages show the home title when shared | Static hosting: link previews do not run JavaScript. Use the Node one-hosting setup. |
| Sitemap has `localhost` addresses | It was generated with the wrong settings: run `npm run sitemap`, which always writes the live domain. |
| Staging shows up in Google | Staging must use `APP_ENV=staging` (adds noindex) and the staging deploy's own `robots.txt`; never copy the production one there. |

## Files

`public/robots.txt`, `public/sitemap.xml`, `public/llms.txt`, `public/site.webmanifest`, `public/.htaccess`,
`index.html` (home head), `server/src/seoShell.ts` (page head written by the server), `server/src/lib/sitemap.ts`,
`server/src/scripts/make-seo-assets.ts` (`npm run seo:assets` redraws the social card and icons).
