# OpenShelves Admin API

The back end for the OpenShelves admin dashboard at `https://openshelves.online/admin`.

- **Node 22+, Fastify 5, TypeScript**
- **MySQL 8** with versioned SQL migrations (Drizzle ORM + drizzle-kit)
- **Argon2id** password hashing, server-side sessions, CSRF protection, rate limiting, optional TOTP two-factor
- Image uploads re-encoded with sharp, stored on local disk or S3-compatible storage (Cloudflare R2, AWS S3, MinIO)

The admin **interface** is part of the public site's React app (`src/admin/`). It is a separate, lazy-loaded bundle, so the public pages are unchanged and never download it.

```
openshelves/
├─ src/admin/            admin UI (React, Tailwind) at /admin
├─ server/               this API
│  ├─ src/
│  │  ├─ config.ts       validated environment
│  │  ├─ db/             schema, client, migrate, seed
│  │  ├─ plugins/auth.ts sessions + CSRF
│  │  ├─ routes/         auth, books, taxonomy, media, users, dashboard
│  │  ├─ lib/            passwords, crypto, totp, images, mail, audit
│  │  ├─ storage/        local-disk and S3 drivers
│  │  └─ rbac.ts         roles → permissions
│  ├─ migrations/        generated SQL (committed)
│  └─ deploy/            Apache snippet for /admin deep links
└─ ...
```

## Run it locally

You need Node 22+ and a MySQL 8 database (`docker compose up -d` in `server/` starts one).

```powershell
cd server
npm install
copy .env.example .env          # then edit .env (see below)
npm run db:migrate              # creates the tables
npm run db:seed                 # optional: loads the site's current books and covers
npm run admin:create -- you@example.com "Your Name"   # first Super Admin (asks for a password)
npm run dev                     # API on http://127.0.0.1:5000
```

In another terminal, from the repo root: `npm run dev` and open <http://localhost:3000/admin>. Vite proxies `/api` to the API, so cookies stay same-origin and no extra front-end configuration is needed.

**No Docker?** A portable MySQL can live in `.local-mysql/` (git-ignored): unzip the official MySQL 8.4 Windows build there as `.local-mysql/server`, initialise it once with `mysqld --initialize-insecure --datadir=.local-mysql\data`, and start it any time with `powershell -File server\dev\start-mysql.ps1`. Create a `openshelves` database and user, then point `DATABASE_URL` at it. MySQL 8 authenticates with `caching_sha2_password`, which the driver only allows over TLS, so for a local server append `?ssl=%7B%22rejectUnauthorized%22%3Afalse%7D` to the URL (loopback only; a real database should use proper certificates).

Generate the encryption key for `.env`:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

With `SMTP_HOST` empty, password-reset emails are **printed to the API log** instead of sent. That is fine for development and refused in production.

## Roles

| Permission | Super Admin | Librarian | Content Editor |
| --- | :-: | :-: | :-: |
| View books, authors, categories, activity | ✓ | ✓ | ✓ |
| Edit descriptions, cover, links, sample files and SEO text | ✓ | ✓ | ✓ |
| Feature / unfeature books, reorder featured | ✓ | ✓ | ✓ |
| Upload images | ✓ | ✓ | ✓ |
| Edit, preview, publish, schedule and revert the Homepage and Homepage visuals | ✓ | | ✓ |
| Create books; edit title, ISBN, authors, category, tags, format, price, status… | ✓ | ✓ | |
| Delete / restore books, delete images | ✓ | ✓ | |
| Add / edit / delete authors, categories and tags | ✓ | ✓ | |
| Manage staff (invite, change role, deactivate, reset password and 2FA); Settings; Error log | ✓ | | |

Permissions are enforced on the server for every request (`src/rbac.ts`); the UI only hides what a role can't do. The last active Super Admin can't be demoted or disabled.

## Library management

Everything lives under **Books** in the admin:

- **Add / edit** a book: title, short card description and long detail description, authors (several), genre/category, tags (several), language, publisher, year, ISBN, pages, reading level (beginner / intermediate / advanced), formats (physical / eBook / audiobook), price and currency, availability, purchase / read / listen links, cover image, and SEO title and description.
- **Status**: Draft, Published, **Coming soon** (visible, with a label), Archived; plus **Featured**.
- **Cover**: upload or replace. Images are re-encoded to WebP and stripped of metadata.
- **Sample chapters and audio**: upload PDFs and MP3 / M4A / OGG / WAV files (up to `MAX_FILE_UPLOAD_MB`, default 25 MB). The type is judged by the file's content, not its name.
- **Bulk actions**: select rows to publish, unpublish, feature, unfeature, archive or delete (restore, in the Trash).
- **Featured order**: drag featured books into the order they appear on the public library page, or use the arrow buttons. Both save instantly.
- **Search and filters**: by title, author, ISBN, category, tag, publisher and status; filter by status, category, author, tag and featured; sort by recently edited, newest, title, author, category, popularity (page views), status or year.
- **Preview**: shows the book through the same component and data shape as the public page, whatever its status.
- **Delete**: with **soft delete** on (the default), a deleted book goes to the **Trash** tab. It disappears from the public site at once and can be restored or erased for good. A Super Admin can turn soft delete off under **Settings**; deleting then erases the book, its cover and its files.

## Public library

The visitor-facing pages are in `src/library/` (a lazy-loaded bundle, like the admin):

| URL | Page |
| --- | --- |
| `/library` | catalogue: featured, categories, search, sort, pagination |
| `/library?q=term` | search results (kept out of search engines) |
| `/library/category/:slug`, `/library/author/:slug`, `/library/tag/:slug` | taxonomy pages |
| `/books/:slug` | book detail: cover, authors, descriptions, details, samples, buy/read links, related books |

Only **Published** and **Coming soon** books that are not in the trash are ever returned, and the API never lets browsers cache them, so an edit, unpublish or delete shows up on the next page load.

**SEO.** Each page sets its own title, description, canonical link, Open Graph and Twitter tags and schema.org structured data (Book with Offer and rating, BreadcrumbList). Pagination uses real page URLs. Three things to know about a static site:

1. The tags are added by JavaScript. Google runs it, so pages are indexed normally, but most social-media crawlers don't. For link previews, share `https://<api>/api/v1/share/book/<slug>`: it returns a tiny page with the Open Graph tags and sends people on to the book.
2. Run `npm run sitemap` (in `server/`) before deploying to write `public/sitemap.xml`. `public/robots.txt` already points to it and keeps the admin and private pages out (see `../SEO.md`). The API also serves the live version at `/api/v1/sitemap.xml`.
3. A static host can't send a real HTTP 404 for a missing book, so the page says so and is marked `noindex`. If you later want server-rendered pages, move the site to a host that runs Node.

## Book PDF upload and auto-fill

**Books → Upload books** takes one or many PDFs (drag and drop, or choose files; up to 20 at a time, 100 MB each) and turns each into a **draft** book for you to review. Nothing is ever published automatically.

**What happens.** Each file is checked (it must really be a PDF, and is virus-scanned if `CLAMAV_HOST` is set), stored privately, and queued. A background worker reads it in stages that the queue shows: *Queued → Extracting text → Analyzing metadata → Generating cover → Ready for review* (or *Failed*, with a message and **Retry**). The queue is the `book_documents` table, so results survive restarts and can be reviewed later; documents left half-done by a crash go back in the queue.

**What is detected** (each value is stored with where it came from and a confidence level, and shown in the form as *Auto-detected* or *Auto-generated*, with High/Medium/Low badges; missing or doubtful fields are outlined in yellow):

| Field | How |
| --- | --- |
| Title | PDF metadata (if it isn't junk such as "Microsoft Word - …"), else the biggest text on the first pages, else the file name (Low) |
| Authors | metadata and "by …" lines on the title page; matched to your existing authors, otherwise suggested as a new author you can add with one click |
| ISBN | ISBN-10/13 near the front or back, **only if the check digit is valid**; a warning if another book already has it |
| Language | the script (Bengali, Arabic, Cyrillic, CJK…) or common-word statistics (English, French, German, Spanish, Italian, Portuguese, Dutch, Swedish) |
| Pages | the real page count |
| Year published | a copyright or "first published" line only. The PDF's creation date is **not** used |
| Category | recurring words scored against your categories |
| Description | with `ANTHROPIC_API_KEY`: ~150–300 original words written by a Claude model from short excerpts (marked *AI suggested*). Without it: a short factual summary built from the detected details (marked Low confidence) |
| Rating | never filled in |

Anything not found is left empty and marked *Not found: please fill this in*. Nothing is invented.

**Cover.** If page one is real artwork (little text, not mostly white) it is used, re-encoded to WebP with metadata removed. Otherwise an **original cover is generated** from the title, author and category in the OpenShelves look (editorial colour, one geometric motif, bold type, a footer band). Titles in non-Latin scripts can't be drawn by the bundled font, so no cover is made for them and you are asked to upload one. A cover can be replaced like any other.

**Review.** *Review and create draft* opens the Add book form pre-filled. Choose **Save as draft** (default), **Save and preview**, or **Publish…** (asks you to confirm, and lists any uncertain fields you haven't changed). Saving returns you to the Books list. The original PDF stays linked to the book (*Source PDF* card: download, or delete the stored file without touching the book).

**Also.** Duplicate files (same content) are flagged; documents can be re-processed, removed, or filtered (Processing, Needs review, Failed, Drafts created); the Books list has a *Source* filter and a "Recent uploads" panel. Only Super Admins and Librarians can use it. The extracted text is kept in private storage only, never in an API response, for internal re-analysis.

**Limits.** Scanned PDFs (pages as images) have no text and fail with a clear message: run them through OCR first. Password-protected and damaged files fail with their own messages. `PDF_MAX_MB` and `PDF_MAX_PAGES` set the size and page limits.

## Comics

A second content type beside books, with its own tables (`comics`, `comic_pages`, `comic_series`, `creators`, `comic_credits`, `comic_uploads`, reader accounts) and the same admin shell, sign-in, roles, storage and activity log. Books are untouched.

**Upload.** **Comics → Upload comics** takes PDF, CBZ, CBR or a ZIP of numbered page images (single or many; up to 20 at a time, `COMIC_MAX_MB` and `COMIC_MAX_PAGES` each). The real file type is judged by its first bytes, never its name, files are virus-scanned if `CLAMAV_HOST` is set, and archives are checked for zip-bomb ratios, size and entry limits. Each file becomes a **private draft** at once and is read in the background (*Queued → Reading the file → Building pages → Making the cover → Ready for review*). Nothing is ever published automatically.

**What is read, in this order, field by field** (each value keeps where it came from and a High / Medium / Low confidence; the review form shows it and outlines doubtful fields):

1. `ComicInfo.xml` inside CBZ/CBR: title, series, issue number, volume, story arc, writer, penciler, inker, colorist, letterer, cover artist, publisher, year, month, genre, tags, language, age rating, summary, characters, reading direction (manga), the front-cover page. High confidence.
2. A PDF's own properties and bookmarks (title, author as a *Low* writer, subject, keywords, an issue number in the bookmarks).
3. **OCR** of the cover and the next pages, only when the file has no `ComicInfo.xml` and `COMIC_OCR=true` (English, with the model bundled in `@tesseract.js-data/eng`; slow and memory-hungry, so it is off by default). Labelled credits ("Written by…", "Art by…", "Inks:", "Colors by…", "Published by…", a © line) are parsed; Medium or Low confidence.
4. The file name (`Series v02 #015 (2020).cbz`): series, volume, issue, year; a bare trailing number is Low.

**Never invented.** A writer, artist, issue number, publisher, year, genre or synopsis the file does not give is left blank and listed under *Needs review*. The page count is counted from the pages; a different count in the metadata raises a warning. The language is assumed English (marked Low) when the file says nothing. Editing a field, or ticking *I have checked every field*, removes its auto-detected mark; **Read the file again** only refreshes fields you have not confirmed.

**Cover.** A file called `cover.*`, or the front-cover page named in `ComicInfo.xml`, or page one; if that image is unusable, an original cover is generated in the OpenShelves look. Replace it, or use any page as the cover, at any time.

**Pages.** Every page is re-encoded (metadata removed) into three WebP sizes: a thumbnail, a standard reading size and a high-resolution zoom size. Page numbers are stable; pages can be reordered (drag, or the arrows), replaced or deleted. Wide pages are marked as double-page spreads. The original archive is kept in private storage only, is never served, and is deleted with the comic.

**Access and rights.** Per comic: **Public**, **Registered users only** or **Private**; an optional per-reader **watermark** (the reader's email, or a guest id) stamped on the server; downloads off unless switched on (then a CBZ of the reading-size pages, never the original); copyright holder, licence type, notes and expiry. A comic cannot be published until a licence is chosen and the rights are confirmed. Changing status, access or rights needs `comics:publish` (Super Admin, Librarian); Content Editors can only look.

**Protecting the pages.** Page images are served only through the API, to someone allowed to read that comic, and only with a short-lived signed token (issued by `GET /comics/:slug/read`, bound to the reader, renewed automatically). Requests from other sites (`Sec-Fetch-Site: cross-site`, or a foreign `Referer`) are refused, page requests are rate-limited, restricted pages are never cached, and every page response is `noindex`. `robots.txt` disallows `/api/`; the sitemap lists detail, series and creator pages, never images.

**Reader accounts.** Visitors can register and sign in on the public site (`/account/sign-in`): a separate table, cookie and session from staff, with Argon2id passwords, lockout after repeated failures and a generic error. A reader session grants nothing in the admin. It enables *Registered users only* comics, saved progress and bookmarks on every device, and watermarks with the reader's email. There is no email verification or password reset for readers yet.

**Reading statistics.** Views (one per visitor per comic per half hour), readers, completion rate and average pages read, per comic, from anonymous reading progress.

**The reader** (`/comics/:slug/read`) is built with CSS 3D (no WebGL): a closed book that opens, then pages that turn as sheets that bend, dragged or tapped or with the keys; single page or two-page spreads on wide screens; right-to-left turning for manga; zoom and pan on the full-resolution page; full screen; a progress bar, jump to page, bookmarks, *Continue reading*; a soft page-turn sound (off by default). The next two pages are fetched before they are needed and pages load lazily. Visitors who prefer reduced motion, or whose browser cannot do 3D, get a flat reader with the same controls; `?flat=1` forces it.

**Settings.** `COMIC_MAX_MB` (default 300), `COMIC_MAX_PAGES` (600), `COMIC_WORKERS` (1; 0 turns the background worker off), `COMIC_OCR` (false).
## Homepage content

**Admin → Homepage** edits everything the public home page says and shows, with no code:

- **Sections and text**: the hero heading, supporting lines, button text and button link; every section's small heading, title, subtitle and button labels; drag sections into a new order, switch any of them off (the hero stays first and the footer last). The navigation links to hidden sections disappear on their own.
- **Featured books**: a section showing books from the library, chosen by hand (search and order them) or by a rule: the library's Featured list, newest, most viewed, highest rated, or a category. Only published or coming-soon books are ever shown, so a draft or deleted book can't leak onto the homepage.
- **Announcement** bar, **banners** (a panel with text, a button and an optional image), **promo cards**, **testimonials** and **FAQ questions**: add, edit, copy, reorder, switch on and off.
- **Preview** shows the real homepage in a frame (desktop, tablet, phone) and updates as you type; *Preview full page* opens it in its own tab with a banner. Both show the unpublished draft, including the unpublished Homepage visuals.
- **Publish or revert safely**: *Save draft* keeps work private. *Publish* lists exactly what changes, then goes live now or at a time you pick. Every publish is kept in *History*: *Revert to this* puts an earlier version live at once (and the version it replaces is kept too), *Load into draft* lets you edit an old one. *Discard draft* and *Reset to default* are there too.

The text the site shipped with is the default, so the homepage is word-for-word as before until you publish a change. Content is stored in the database (`homepage_versions`, validated on every save) and loaded from `GET /api/v1/homepage`. If the API is slow or down the page waits at most 1.2 s, then uses the last version that browser saw, then the built-in text. Buttons can only link to `http(s)` addresses, a site path, a `#section` or `mailto:`.

## Homepage visuals

**Admin → Homepage visuals** controls the floating covers around the homepage headline, with no code changes:

- Each object is an **image** (a built-in cover or poster, or your upload: PNG, JPEG, WebP, AVIF or a plain SVG), an **icon** (24 built in) or an **emoji**, on a coloured card.
- Per object: colour, shape, size, opacity, blur, animation style (burst or drift), speed, rotation speed, direction (clockwise or mirrored), heading, horizontal and vertical shift, and layer (z-index).
- **Responsive**: show or hide each object on phones, tablets and desktops, and override its size, speed and position per device.
- Add, duplicate, delete, switch on and off, and drag to reorder objects (up to 40).
- **Live preview**: the real homepage in a frame (desktop, tablet or phone width) that updates as you edit. Nothing is public until you publish.
- **Draft and publish**: *Save draft*, then *Publish* now or **schedule** a date and time. A scheduled design switches on by itself (the API serves the newest version whose time has passed, so no background job is needed) and can be cancelled before then. Earlier versions are kept and can be loaded back into the draft.
- **Reset to default** restores the design the site shipped with, and can publish it at once.

Settings are stored in the database (`visual_versions`), validated on every save, and loaded by the homepage from `GET /api/v1/visuals`. If the API is slow or down, the homepage waits at most 0.7 s, then uses the last design that browser saw, then the built-in one. The covers are drawn in the existing WebGL canvas (no extra DOM elements), never intercept clicks or taps, and respect reduced-motion settings. Uploaded SVGs are never served as SVG: they are checked (no scripts, event handlers or links to other files), drawn to pixels and kept as WebP.

## Security model

> Deployment steps, environment variables, staging and backups are in [../DEPLOYMENT.md](../DEPLOYMENT.md).


- **Passwords**: Argon2id (19 MiB, 2 passes). Minimum 12 characters, common passwords refused. Login does the same work for unknown emails so timing doesn't reveal accounts.
- **Sessions**: a 256-bit random token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie (`__Host-` prefixed in production when the API shares the site's host). Only its SHA-256 is stored. Sessions expire after 60 minutes idle or 12 hours total (configurable), are replaced at every sign-in, and are all revoked when a password is reset or changed.
- **CSRF**: every state-changing request must carry an `X-CSRF-Token` header matching a token bound to the session, **and** an `Origin` in `ALLOWED_ORIGINS`.
- **Rate limiting**: 10 sign-in attempts per 15 minutes per IP, plus an account lock (15 minutes) after 5 wrong passwords; stricter limits on password reset and 2FA. The limiter is in memory, so run one API instance (or put a shared store behind it) if you scale out.
- **Two-factor**: optional TOTP. The secret is AES-256-GCM encrypted at rest; each code works once; 10 single-use recovery codes are stored hashed.
- **Password reset**: single-use, hashed, 60-minute links; the response never reveals whether an email exists.
- **Uploads**: type judged by content (not file name), re-encoded to WebP (drops EXIF/metadata and embedded payloads), random file names, size and pixel limits. The storage bucket stays private; images are served through the API with `nosniff`.
- **Headers/CORS**: strict CSP for the API, HSTS in production, CORS only for `ALLOWED_ORIGINS`.
- **Audit log**: sign-ins, failed sign-ins, and every create/edit/delete, publish and revert are recorded and shown under *Activity*.
- **Error log**: server errors are stored with a request ID (also returned as `X-Request-Id`) and shown to Super Admins under *Error log*; secrets and cookies are redacted.
- **HTTPS only**: in production plain HTTP is refused (`426`); set `TRUST_PROXY=true` behind a TLS-terminating proxy.
- **Virus scanning**: set `CLAMAV_HOST` and every upload is scanned by ClamAV (`CLAMAV_REQUIRED=true` refuses uploads when the scanner is down).
- **Staging**: `APP_ENV=staging` adds a banner in the admin and `X-Robots-Tag: noindex`.

## Deploying

Your public site is static and goes up by FTP as before (`deploy.bat`). The API needs somewhere to run Node, and a MySQL database:

1. **Database**: any managed MySQL 8 (PlanetScale, Railway, Aiven, your host's MySQL…). Put its URL in `DATABASE_URL`.
2. **API host**: Render, Railway, Fly.io, a VPS… Build with `npm run build`, start with `npm start`. Run `npm run db:migrate` on every deploy (a release/pre-deploy command), and `npm run admin:create` once.
3. **Domain**: point `api.openshelves.online` at the API. Because it's a sibling subdomain, set `COOKIE_DOMAIN=.openshelves.online` so the session cookie is shared, `TRUST_PROXY=true`, and:

   ```
   NODE_ENV=production
   ALLOWED_ORIGINS=https://openshelves.online
   APP_URL=https://openshelves.online
   ENCRYPTION_KEY=<64 hex chars>
   SMTP_HOST=… (and SMTP_USER / SMTP_PASS / MAIL_FROM)
   STORAGE_DRIVER=s3          # R2/S3, with S3_* set
   ```

4. **Front end**: build with `VITE_ADMIN_API_URL=https://api.openshelves.online` (put it in `.env.local`), then deploy as usual.
5. **Deep links**: add the snippet in `deploy/htaccess-admin.txt` to the `.htaccess` on your hosting so `/admin/books` opens the app on refresh.
6. If the API ends up on a *different* site (not a subdomain of the site), cookies won't be sent cross-site under `SameSite=Lax`; keep them under one registrable domain.

Back up the database and the uploads bucket. Rotating `ENCRYPTION_KEY` invalidates every enrolled authenticator (those users would need a 2FA reset).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API with reload |
| `npm run build` / `npm start` | compile to `dist/` / run it |
| `npm run typecheck` / `npm test` | type check / unit tests |
| `npm run db:generate` | write a new SQL migration after changing `src/db/schema.ts` |
| `npm run db:migrate` | apply migrations |
| `npm run db:seed` | load the site's current books and covers (safe to repeat) |
| `npm run admin:create -- <email> "<name>"` | create a Super Admin |
| `npm run sitemap` | write `../public/sitemap.xml` from the database |
| `npm run backup` / `npm run restore -- <file> --yes [--media]` | back up / restore the database and uploaded files (see DEPLOYMENT.md) |
| `npm run migrate:prod`, `admin:create:prod`, `backup:prod`, `restore:prod`, `sitemap:prod` | the same commands from the compiled build (`npm run build` first), for servers without dev tools |

To run the database tests, point `TEST_DATABASE_URL` at an empty, disposable MySQL database, for example `TEST_DATABASE_URL=mysql://user:pass@127.0.0.1:3306/openshelves_test npm test`. Without it, those tests are skipped.

## API overview

**Admin** (`/api/v1/admin`, signed in, CSRF-protected): `auth/*` · `dashboard` · `search?q=` · `documents` (upload, list, retry, delete, file) · `books` (list with filters and sorts; `featured`; `featured-order`; `bulk`; `:id` get / patch / delete; `:id/preview`; `:id/restore`; `:id/permanent`; `:id/files`) · `authors`, `categories`, `tags` (CRUD) · `media` · `users` · `activity` · `visuals` (draft, publish, reset, restore, scheduled, assets) · `settings`.

**Public** (`/api/v1`, no sign-in, read-only): `books` (q, category, tag, author, sort, page) · `books/:slug` · `featured` · `categories` · `tags` · `authors` · `files/:id` · `media/:id/(full|thumb)` · `visuals` · `share/book/:slug` · `sitemap.xml` · `comics` (catalog, filters, series, creators, `:slug`, `:slug/read`, `:slug/pages/:n/:size`, share) · `account` (visitor register, sign in, sign out, me); visitors can also post reading progress and bookmarks.

## Not included yet

- The home page's own Library and Catalog sections still show the built-in sample books. The `/library` pages are the database-driven catalogue. Pointing those sections at the API is a small follow-up.
- "Active users" on the dashboard counts staff who signed in within 30 days (the site has no customer accounts yet).
- Search uses `LIKE` matching, which is fine for thousands of books. Add a MySQL `FULLTEXT` index if the catalogue grows much larger.
- Page views for "popularity" count one view per visitor per book per half hour, held in memory, so the window restarts if the API restarts.
