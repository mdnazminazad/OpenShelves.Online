# Deploying OpenShelves with the admin dashboard

This guide takes the site from your computer to production. **Want everything on one hosting account? Start at [Everything on one hosting account](#everything-on-one-hosting-account-website--admin--api).** The rest covers the API and database, connecting the admin to the existing site, staging, backups and the security settings. For what each part does, see [server/README.md](server/README.md).

## Everything on one hosting account (website + admin + API)

If your hosting runs Node.js, one account can serve the public site, `/admin` and the API together, all at `https://openshelves.online`. The API server also serves the built website, so there is no second domain, no CORS and nothing to connect. This is the simplest way to host the project.

**First check that your hosting can do it:** in cPanel, look under *Software* for **Setup Node.js App**. If it is missing, ask your host to enable Node.js, or use a small VPS (the same bundle runs with `node app.js` behind Caddy/nginx, see the rest of this guide).

### What to do

1. **Build the upload** on your computer, from the project folder:

   ```powershell
   npm run bundle:host
   ```

   This creates `hosting-bundle.zip` (and the same files in `hosting-bundle/`): the website, the admin and API server, the database migrations and a startup file. It changes nothing on your hosting and commits nothing.
2. **Database:** cPanel → *MySQL® Databases*. Create a database and a user, then add the user to the database with *All Privileges*. cPanel puts your account name in front of both names (for example `acme_openshelves`).
3. **Email:** cPanel → *Email Accounts*. Create `no-reply@openshelves.online` (password reset and invitation emails use it).
4. **Upload:** cPanel → *File Manager*. In your home folder (**not** `public_html`) create `openshelves-app`, upload `hosting-bundle.zip` into it and *Extract*. You should see `app.js`, `package.json`, `dist`, `site`, `migrations` and `env.template` directly inside `openshelves-app`.
5. **Create the app:** cPanel → *Setup Node.js App* → *Create Application*:
   - Node.js version: **22** (use the highest offered; 20 may work but is untested)
   - Application mode: **Production**
   - Application root: `openshelves-app`
   - Application URL: `openshelves.online` (leave the path empty)
   - Application startup file: `app.js`
6. **Settings:** in File Manager (turn on *Show Hidden Files* in its Settings) copy `env.template` to `.env` and edit it: the `DATABASE_URL`, the email details, and `INITIAL_ADMIN_EMAIL` / `INITIAL_ADMIN_NAME` / `INITIAL_ADMIN_PASSWORD` (12+ characters, not your email). `ENCRYPTION_KEY` is already a fresh random value: **never change it afterwards** and keep a private copy of `.env`.
7. **Install and start:** on the Node.js app page press **Run NPM Install**, then **Restart**. On first start the server builds the database tables and creates your Super Admin.
8. **Remove the old static site:** the old build in `public_html` (`index.html`, `assets/`, …) would be served by Apache before the app. Move it somewhere safe or delete it, but keep the `.htaccess` that cPanel just wrote there (it connects the domain to the app). Also turn on *Domains → Force HTTPS Redirect*.
9. **Check it:** open `https://openshelves.online` (the site), `https://openshelves.online/admin` (sign in with the account from step 6), and `https://openshelves.online/api/v1/books` (a list of your published books, empty at first). Then edit `.env` again and **delete the three `INITIAL_ADMIN_*` lines** (they hold a password), restart, and switch on two-step verification under *Account*.

### Updating later

Run `npm run bundle:host` again, upload the zip to the same folder and extract over it (the zip never contains `.env`, `uploads/` or `backups/`, so your settings and files are kept), press **Run NPM Install** only if the dependencies changed, then **Restart**. New database changes are applied automatically (`AUTO_MIGRATE=true`). **Do not use `deploy.bat` in this setup:** it uploads the static site into the web root, over the app.

### Good to know on shared hosting

- **Back up before updates.** Uploaded files live in `openshelves-app/uploads`, backups in `openshelves-app/backups`. cPanel's *Backup* covers the folder and the database; `npm run backup` (from the terminal that the Node.js app page offers, if your plan has one) makes a database-and-media backup you can download.
- **PDF reading uses memory.** The bundle sets `DOC_WORKERS=1` and `PDF_MAX_MB=50`; raise them if your plan allows. If a large PDF fails with "server error", your host's memory limit is the likely cause.
- **Idle apps are put to sleep** by many hosts. The next visit wakes the app; a PDF that was being read is picked up again automatically.
- **Request size limits:** some hosts cap uploads below `PDF_MAX_MB`. If uploads fail around a fixed size, ask the host to raise it.
- **Headers:** the app sends the security headers and Content-Security-Policy itself, so the `.htaccess` snippet in `server/deploy/` is not needed here.
- **If the app will not start:** the Node.js app page and the log file the host writes in the app folder (often `stderr.log`) show why. A message listing invalid settings names the line in `.env` to fix.

## How the pieces fit (two-host setup)

```
 Visitors / admins' browsers
        │  https://openshelves.online        (static site: React app, uploaded by FTP as today)
        │       /            home page        reads  GET  api.…/api/v1/homepage, /visuals, /books…
        │       /library, /books/…            reads  the public API
        │       /admin/…                      reads/writes the admin API with a session cookie
        ▼
 https://api.openshelves.online               (Node API: Fastify)  ──►  MySQL 8
        │                                                     └──►  uploads: local disk or S3/R2
        └── optional: ClamAV virus scanner (clamd), SMTP for password-reset emails
```

Your current FTP hosting only serves static files, so the **API needs a host that can run Node** (a small VPS, Render, Railway, Fly.io…) and a **MySQL 8** database. The static site keeps deploying exactly as before with `deploy.bat`. Until the API is online the public homepage still works: it falls back to the design built into the site.

Use one registrable domain for both (`openshelves.online` and `api.openshelves.online`). The session cookie is then "same-site", which is what lets the admin stay signed in.

## What you need

| Need | Notes |
| --- | --- |
| A host for the API | Node 22+, or Docker. 512 MB RAM is enough to start. It must be able to keep running, and to reach MySQL. |
| MySQL 8 | Managed (Railway, Aiven, your host's) or the container in `server/docker-compose.prod.yml`. Create a database `openshelves` and a user that can only use it. |
| A DNS record | `api.openshelves.online` pointing at the API host. TLS (HTTPS) certificate: Let's Encrypt via Caddy/nginx, or your host's built-in HTTPS. |
| An SMTP account | For password-reset and invitation emails (any provider: Postmark, SES, Brevo, Gmail SMTP…). Required in production. |
| Optional: S3/R2 bucket | For uploaded files that survive redeploys on hosts without a persistent disk. Otherwise mount a persistent disk at `UPLOAD_DIR`. |
| Optional: ClamAV | Virus scanning of uploads (`clamav/clamav` Docker image). |

## 1. Environment variables (API)

Set these on the API host (or in `server/.env` there). Nothing secret is ever committed: `.env` is git-ignored. The API refuses to start in production with an unsafe or incomplete configuration and says what is wrong.

| Variable | Production value |
| --- | --- |
| `NODE_ENV` | `production` |
| `APP_ENV` | `production` (use `staging` on the staging copy) |
| `PORT` / `HOST` | `5000` / `0.0.0.0` (or `127.0.0.1` behind a proxy on the same machine) |
| `DATABASE_URL` | `mysql://openshelves:PASSWORD@db-host:3306/openshelves` |
| `ALLOWED_ORIGINS` | `https://openshelves.online` (comma-separate more, e.g. staging) |
| `APP_URL` | `https://openshelves.online` (used in reset emails and the sitemap) |
| `COOKIE_DOMAIN` | `.openshelves.online` (needed because the API is on a subdomain) |
| `TRUST_PROXY` | `true` when a proxy or load balancer ends HTTPS in front of the API |
| `ENCRYPTION_KEY` | 64 random hex characters: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Keep a copy somewhere safe: losing it locks out everyone's two-step verification. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `MAIL_FROM` | your email provider's settings |
| `STORAGE_DRIVER` | `s3` with `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; or `local` with `UPLOAD_DIR` on a persistent disk |
| `CLAMAV_HOST`, `CLAMAV_PORT`, `CLAMAV_REQUIRED` | the scanner's address; `true` refuses uploads if it can't be reached |
| `BACKUP_DIR`, `BACKUP_KEEP` | where backups go, and how many database dumps to keep (default 14) |
| `SESSION_IDLE_MINUTES`, `SESSION_ABSOLUTE_HOURS` | sign-out after 60 idle minutes / 12 hours (defaults) |
| `MAX_UPLOAD_MB`, `MAX_FILE_UPLOAD_MB` | image limit (5) and sample-file limit (25) |
| `PDF_MAX_MB`, `PDF_MAX_PAGES`, `DOC_WORKERS` | limits for uploaded book PDFs (100 MB, 1,000 pages) and how many are read at once (2; `0` turns the background reader off) |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | optional: lets a Claude model write the auto-generated book descriptions from short excerpts of each PDF. Without it a short rule-based summary is used and nothing leaves your server |
| `ERROR_LOG_DAYS` | how long server errors are kept in the admin's Error log (90) |

Front end (read when the site is built): `VITE_API_URL=https://api.openshelves.online` in `.env.local`.

## 2. Database and first start

Run these on the API host, with the environment above:

```bash
# with Node installed (from the server/ folder)
npm ci
npm run build
npm run migrate:prod                                        # creates/updates the tables: run on EVERY deploy
npm run admin:create:prod -- you@example.com "Your Name"    # once: the first Super Admin (asks for a password)
npm start                                                   # or run it under pm2 / systemd / your host's process manager
```

```bash
# or with Docker (from the repository root)
docker build -t openshelves-api server
docker run --rm --env-file server/.env openshelves-api npm run migrate:prod
docker run --rm --env-file server/.env -it openshelves-api npm run admin:create:prod -- you@example.com "Your Name"
docker run -d --restart unless-stopped --env-file server/.env -p 5000:5000 -v openshelves-uploads:/data/uploads openshelves-api
```

To bring over your current sample books, covers and categories once, run `npm run db:seed` from a checkout of the repository (it reads `src/api/books.ts`). Skip it if you will add books in the admin.

Check it: `https://api.openshelves.online/health` returns `{"ok":true}`, and `https://api.openshelves.online/api/v1/homepage` returns JSON.

**HTTPS is mandatory.** In production the API answers `426` to any plain-HTTP request (except `/health`) and sets cookies as `Secure`. The proxy in front must send `X-Forwarded-Proto: https`; Caddy and most hosts do by default.

## 3. Connect the admin to the existing site

1. **Build the site pointing at the API.** In `.env.local` (git-ignored) put `VITE_API_URL=https://api.openshelves.online`.
2. **Add the rewrite and security rules.** Open `server/deploy/htaccess-admin.txt` and add its lines to the `.htaccess` already on your hosting (do not replace the file). This makes `/admin`, `/library` and `/books/…` open the app when typed or refreshed, forces HTTPS, and sets security headers plus a Content-Security-Policy for `/admin`.
3. **Generate the sitemap** (do this before every static deploy): `npm run sitemap` from `server/` on your machine (or `npm run sitemap:prod` on the API host), then deploy. This writes `public/sitemap.xml` with the live domain (`--base=https://your-domain` to change it). With the one-hosting Node app `/sitemap.xml` is generated live and this step is not needed. After the first deploy, follow [SEO.md](SEO.md) to submit it to Google.
4. **Deploy the site as usual** with `deploy.bat` (it builds, pushes to Git and uploads by FTPS). The FTP account must point at your site's web folder (the "document root" shown under Domains in cPanel).
5. **Open `https://openshelves.online/admin`**, sign in with the account you created, turn on two-step verification under *My account*, then invite your team under *Staff*.
6. **Test the checklist below.**

Nothing about the public design changes: the home page renders exactly what it did until you edit something in *Homepage* or *Homepage visuals* and publish it.

### After-deploy checklist

- [ ] `https://openshelves.online` looks as before; the hero covers swirl.
- [ ] `/library` lists your books; a book page opens; the footer link "Browse all books" works.
- [ ] `/admin` redirects to the sign-in page; wrong passwords are refused; signing in works and stays signed in across pages.
- [ ] *Homepage*: change a heading, see it in the preview, publish, reload the public site, then revert it from *History*.
- [ ] *Books*: add a book as Draft; confirm it is **not** visible at `/library`; publish it; confirm it is; delete it; confirm it disappears at once; restore it from *Trash*.
- [ ] Upload a cover image (and a PDF sample, if you use them).
- [ ] *Staff*: invite yourself a test account; the email arrives; the link sets a password.
- [ ] Browser console on `/admin` shows no CSP errors.

## 4. Roles

| | Super Admin | Librarian | Content Editor |
| --- | :-: | :-: | :-: |
| Books, authors, categories, tags, media (create, edit, delete) | ✓ | ✓ | edit descriptions, covers, links, SEO, featured only |
| Delete books | ✓ | ✓ | |
| Homepage content and visuals (edit, preview, publish, revert) | ✓ | | ✓ |
| Staff: invite, change roles, deactivate, reset password / 2FA | ✓ | | |
| Settings, error log, activity log | ✓ | activity | activity |

Every request is checked on the server against these rules; the screens only hide what a role can't do. A test lists every admin route and checks each one answers `401` when signed out.

## 5. Staging (a safe copy to try changes first)

A staging copy is a second site and a second API with its **own database**, so nothing you try there touches the live site.

1. Create `staging.openshelves.online` (a subdomain in cPanel, with its own FTP account) and `staging-api.openshelves.online` for a second API instance.
2. Create a second MySQL database and a second set of environment variables with `APP_ENV=staging`, `ALLOWED_ORIGINS=https://staging.openshelves.online`, `APP_URL=https://staging.openshelves.online`, `COOKIE_DOMAIN=.openshelves.online` and a different `ENCRYPTION_KEY`. Staging shows a yellow banner in the admin and sends `X-Robots-Tag: noindex` on every API response.
3. Run `migrate:prod` and `admin:create:prod` against the staging database. Seed it with a copy of production: `npm run backup:prod` on production, then `npm run restore:prod -- <file> --yes` with the staging database's environment.
4. On your computer create `.env.staging` with `VITE_API_URL=https://staging-api.openshelves.online` and `.deploy.staging.env` (copy `.deploy.env.example`) with the staging FTP account. Both are git-ignored.
5. Deploy staging with `node scripts/deploy.mjs --staging`. It builds in staging mode, uploads to the staging site only, writes a `robots.txt` that disallows everything, adds a `noindex` tag, and **never commits or pushes**.
6. When you are happy, repeat the same change on production (or deploy the same code with `deploy.bat`).

## 6. Backups and restore

`npm run backup` (or `backup:prod`) writes a timestamped, gzipped SQL dump of the whole database to `BACKUP_DIR/database/` and mirrors every uploaded file into `BACKUP_DIR/media/`. It needs no extra tools, reads from local disk or S3/R2, and keeps the newest `BACKUP_KEEP` dumps (media files are only copied when new or changed).

**Schedule it** (daily is a good start):

- Linux/macOS: `crontab -e`, then `15 3 * * * cd /path/to/server && npm run backup:prod >> backup.log 2>&1`
- Docker: `15 3 * * * docker exec openshelves-api npm run backup:prod` (the `backups` volume holds the files)
- Windows: Task Scheduler, a daily task running `npm run backup` in the `server` folder.

**Copy backups off the server** (another machine, or a bucket: `aws s3 sync backups s3://your-backup-bucket`, `rclone sync`, or your host's snapshot feature). A backup that lives only on the server it protects is not a backup. Also keep a copy of `ENCRYPTION_KEY` apart from the backups.

**Restore** replaces everything in the database with a dump, so it refuses to run without `--yes`:

```bash
npm run restore -- backups/database/openshelves-2026-12-09T03-15-00-000Z.sql.gz --yes --media
npm run db:migrate        # in case the backup is from an older version
```

Restoring recreates every table and is not atomic: if it is interrupted the database may be half-restored. So rehearse it on staging first, take a fresh backup before restoring over production, and then restore again from the same file if anything stops midway. `--media` copies the mirrored files back into local `UPLOAD_DIR`; for S3/R2 upload the `media` folder to the bucket with your provider's tool. Soft-deleted books and earlier homepage versions are in the dump, so they come back too.

The backup and restore round trip is covered by an automated test (data with quotes, emoji, JSON and binary survive exactly).

## 7. Security: what is on, and what you must do

Built in and tested:

- **Sign-in:** Argon2id password hashes, 12-character minimum, lock-out after repeated failures, optional two-step verification with single-use recovery codes, password-reset links that work once, sessions that expire when idle, and every other session is ended when a password changes.
- **Cookies:** `HttpOnly`, `Secure`, `SameSite=Lax`, `__Host-` prefixed when the API shares the site's host. **CSRF:** every state-changing request needs a per-session token and a trusted `Origin`.
- **HTTPS-only** (426 on plain HTTP in production), HSTS, `nosniff`, strict CSP on the API, CORS only for `ALLOWED_ORIGINS`, rate limits on sign-in, reset, 2FA and uploads.
- **Injection:** all database access is parameterized (Drizzle); search text is escaped; sort keys and IDs are validated against fixed lists. Every body, query and link is validated with a schema, and links in admin-edited content can only be `http(s)`, a site path, `#anchor` or `mailto:`.
- **Uploads:** type decided by content, size and pixel limits, images re-encoded to WebP (metadata removed), SVG checked and drawn to pixels (never served as SVG), PDFs/audio only served with `nosniff`, random file names, nothing uploaded is ever executed. **With `CLAMAV_HOST` set, every upload is also scanned by ClamAV** and infected files are rejected.
- **Logs:** every sign-in, failed sign-in, create/edit/delete, publish and revert is in the *Activity* log; every server error is in *Error log* with a request ID that is also returned in the `X-Request-Id` header; secrets and cookies are redacted from logs.

Yours to do: keep the host and Node updated (`npm audit` regularly), use a unique strong `ENCRYPTION_KEY`, enable two-step verification for every Super Admin, restrict the MySQL port to the API host, and keep backups off the server. `server/.env`, `.deploy.env` and `.deploy.staging.env` hold secrets: never commit or email them.

## 8. Updating, and going back

1. Take a backup (`npm run backup:prod`).
2. Deploy the new API code, run `npm run migrate:prod`, restart it. Migrations only add or alter; they never drop your data.
3. Deploy the site with `deploy.bat`.
4. To undo a bad homepage change use *Homepage → History → Revert*; a deleted book is in *Books → Trash*. To undo a bad code release, redeploy the previous version and, only if a migration must be undone, restore the backup from step 1.

## 8b. Uploading book PDFs

**Books → Upload books** reads PDFs and fills in the Add book form. See [server/README.md](server/README.md#book-pdf-upload-and-auto-fill) for how it works. For deployment:

- The reader runs inside the API process (`DOC_WORKERS`, default 2), so run a **single API instance** or give each its own database to avoid two servers racing for the queue (the claim step is safe, but one worker is simpler).
- Originals and their extracted text are stored under `pdfs/` and `texts/` in your uploads storage (local disk or S3/R2), never served publicly, and included in `npm run backup`.
- The Docker image already contains what it needs (prebuilt native canvas, bundled brand font); no system fonts or Poppler/Ghostscript are required.
- Give the API enough memory for your largest PDFs (a 100 MB PDF can use several hundred MB while being read).
- With `CLAMAV_HOST` set, every PDF is virus-scanned before it is stored.

## 8c. Comics

**Comics → Upload comics** and the public reader at `/comics` need nothing extra beyond the API, MySQL and storage you already have (see [server/README.md](server/README.md#comics)). For deployment:

- **Run the migration** (`npm run migrate:prod`, or it runs by itself with `AUTO_MIGRATE=true`): it adds the comic and reader-account tables.
- **Storage:** every page is stored three times (thumbnail, reading size, zoom size) next to the private original file, so a 100-page comic uses roughly 30–60 MB. Put `UPLOAD_DIR` on a persistent disk or use S3/R2, and include it in backups (`npm run backup` already does).
- **Memory and time:** reading a comic runs inside the API process (`COMIC_WORKERS`, default 1). Archives are read in memory, so give the process headroom for your biggest file (roughly its size plus a few hundred MB). On small shared hosting lower `COMIC_MAX_MB` (the one-hosting bundle sets 100) and keep `COMIC_WORKERS=1`.
- **OCR is off** (`COMIC_OCR=false`). Turn it on only on a host with at least 1 GB of free memory; it reads the cover and the next pages of files that have no `ComicInfo.xml`.
- **Single instance:** as with PDFs, run one API instance, or the queue is shared safely but two workers will compete for memory.
- **Reader accounts** use their own cookie (`openshelves_rid`, `__Host-` prefixed in production) and need the same HTTPS and `ALLOWED_ORIGINS` settings as the admin. There is no reader email verification or password reset yet.
- **Rights:** a comic cannot be published until a licence is chosen and rights are confirmed, and the original upload is never served. Only upload comics you may publish.
- **Search engines:** see [SEO.md](SEO.md). `public/robots.txt` keeps `/admin`, `/account`, the comic reader and the private API out and leaves `/api/v1/` open on purpose (the site needs it to show pages); raw API answers carry `X-Robots-Tag: noindex`; every published book, comic, category, author and series is in the sitemap.
## 9. What was and was not tested

Tested automatically (53+ tests, many against a real MySQL 8.4): authentication and roles, all admin routes' protection, CSRF, the HTTPS rule, uploads and their validation, the library module, the homepage and visuals (draft, publish, schedule, revert), SQL-injection inputs, backup and restore, and the ClamAV client against a stand-in scanner. Checked by hand in a browser: the admin screens, the preview, publishing and reverting.

**One-hosting bundle (`npm run bundle:host`):** the zip was extracted into a clean folder, installed with `npm install --omit=dev` and started with `node app.js`. Over HTTP it served the site, `/library` and `/admin` pages, answered a missing file with 404 and unknown API paths with JSON, and sent the right headers; the home, library and admin sign-in pages loaded in a browser with no Content-Security-Policy violations. The server side of this is covered by `site.test.ts`. **Not tested:** the automatic migration and first-admin creation against a real database, and everything on a real cPanel host (Passenger, your Node version, native modules such as `sharp`, `argon2` and the canvas on your Linux server).


**Comics (tested here):** CBZ and ZIP reading, a hand-built RAR (CBR), PDF comics, `ComicInfo.xml` and file-name parsing, OCR of a generated credits page, page building, the Draft-until-published and rights rules, access levels, signed page tokens, hotlink refusal, watermarks, downloads, reader accounts and lockout, progress, bookmarks, statistics, page reordering, trash, and the reader's page logic; in a browser: upload queue, review form, publishing, catalog, detail page, the 3D reader (closed book, opening, curled page turn, two-page, phone layout, zoom, bookmarks, continue reading, right-to-left, flat mode) and visitor sign-up. **Not tested:** real CBR files made by WinRAR (only a hand-built RAR5 with stored files; compressed and RAR4 archives rely on the unrar library), very large comics, encrypted archives, OCR on real scanned covers and on non-English text, the sound, a touch screen (drag and pinch were exercised through the logic, not on a device), Safari and Firefox, and low-end phones.

**Not tested here, so check them on your servers:** the AI-written descriptions (they need your `ANTHROPIC_API_KEY`), PDFs that are password-protected (the error is mapped but I had no encrypted file to try), very large PDFs, non-Latin book titles on generated covers, the Docker image and `docker-compose.prod.yml` (Docker is not installed on the development machine), a real ClamAV daemon, S3/R2 storage, real email delivery, the `.htaccess` rules on your Apache host, and the staging upload to a real FTP account.
