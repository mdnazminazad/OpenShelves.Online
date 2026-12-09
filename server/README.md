# BookNest Admin API

The back end for the BookNest admin dashboard at `https://openshelves.online/admin`.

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

**No Docker?** A portable MySQL can live in `.local-mysql/` (git-ignored): unzip the official MySQL 8.4 Windows build there as `.local-mysql/server`, initialise it once with `mysqld --initialize-insecure --datadir=.local-mysql\data`, and start it any time with `powershell -File server\dev\start-mysql.ps1`. Create a `booknest` database and user, then point `DATABASE_URL` at it. MySQL 8 authenticates with `caching_sha2_password`, which the driver only allows over TLS, so for a local server append `?ssl=%7B%22rejectUnauthorized%22%3Afalse%7D` to the URL (loopback only; a real database should use proper certificates).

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
| Edit Homepage visuals (draft and preview) | ✓ | | ✓ |
| Create books; edit title, ISBN, authors, category, tags, format, price, status… | ✓ | ✓ | |
| Delete / restore books, delete images | ✓ | ✓ | |
| Add / edit / delete authors, categories and tags | ✓ | ✓ | |
| Publish, schedule or reset Homepage visuals | ✓ | | |
| Manage staff, roles, 2FA resets; Settings | ✓ | | |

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
2. Run `npm run sitemap` (in `server/`) before deploying to write `public/sitemap.xml`. `public/robots.txt` already points to it and keeps `/admin` out. The API also serves the live version at `/api/v1/sitemap.xml`.
3. A static host can't send a real HTTP 404 for a missing book, so the page says so and is marked `noindex`. If you later want server-rendered pages, move the site to a host that runs Node.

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

- **Passwords**: Argon2id (19 MiB, 2 passes). Minimum 12 characters, common passwords refused. Login does the same work for unknown emails so timing doesn't reveal accounts.
- **Sessions**: a 256-bit random token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie (`__Host-` prefixed in production when the API shares the site's host). Only its SHA-256 is stored. Sessions expire after 60 minutes idle or 12 hours total (configurable), are replaced at every sign-in, and are all revoked when a password is reset or changed.
- **CSRF**: every state-changing request must carry an `X-CSRF-Token` header matching a token bound to the session, **and** an `Origin` in `ALLOWED_ORIGINS`.
- **Rate limiting**: 10 sign-in attempts per 15 minutes per IP, plus an account lock (15 minutes) after 5 wrong passwords; stricter limits on password reset and 2FA. The limiter is in memory, so run one API instance (or put a shared store behind it) if you scale out.
- **Two-factor**: optional TOTP. The secret is AES-256-GCM encrypted at rest; each code works once; 10 single-use recovery codes are stored hashed.
- **Password reset**: single-use, hashed, 60-minute links; the response never reveals whether an email exists.
- **Uploads**: type judged by content (not file name), re-encoded to WebP (drops EXIF/metadata and embedded payloads), random file names, size and pixel limits. The storage bucket stays private; images are served through the API with `nosniff`.
- **Headers/CORS**: strict CSP for the API, HSTS in production, CORS only for `ALLOWED_ORIGINS`.
- **Audit log**: sign-ins, failed sign-ins, and every create/edit/delete are recorded and shown under *Activity*.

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

To run the database tests, point `TEST_DATABASE_URL` at an empty, disposable MySQL database, for example `TEST_DATABASE_URL=mysql://user:pass@127.0.0.1:3306/booknest_test npm test`. Without it, those tests are skipped.

## API overview

**Admin** (`/api/v1/admin`, signed in, CSRF-protected): `auth/*` · `dashboard` · `search?q=` · `books` (list with filters and sorts; `featured`; `featured-order`; `bulk`; `:id` get / patch / delete; `:id/preview`; `:id/restore`; `:id/permanent`; `:id/files`) · `authors`, `categories`, `tags` (CRUD) · `media` · `users` · `activity` · `visuals` (draft, publish, reset, restore, scheduled, assets) · `settings`.

**Public** (`/api/v1`, no sign-in, read-only): `books` (q, category, tag, author, sort, page) · `books/:slug` · `featured` · `categories` · `tags` · `authors` · `files/:id` · `media/:id/(full|thumb)` · `visuals` · `share/book/:slug` · `sitemap.xml`.

## Not included yet

- The home page's own Library and Catalog sections still show the built-in sample books. The `/library` pages are the database-driven catalogue. Pointing those sections at the API is a small follow-up.
- "Active users" on the dashboard counts staff who signed in within 30 days (the site has no customer accounts yet).
- Search uses `LIKE` matching, which is fine for thousands of books. Add a MySQL `FULLTEXT` index if the catalogue grows much larger.
- Page views for "popularity" count one view per visitor per book per half hour, held in memory, so the window restarts if the API restarts.
