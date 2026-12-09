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
| Edit a book's description and cover | ✓ | ✓ | ✓ |
| Feature / unfeature books | ✓ | ✓ | ✓ |
| Upload images | ✓ | ✓ | ✓ |
| Create books; edit title, ISBN, authors, category, status… | ✓ | ✓ | |
| Delete books and images | ✓ | ✓ | |
| Add / edit / delete authors and categories | ✓ | ✓ | |
| Manage staff, roles, 2FA resets | ✓ | | |

Permissions are enforced on the server for every request (`src/rbac.ts`); the UI only hides what a role can't do. The last active Super Admin can't be demoted or disabled.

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

## API overview

All under `/api/v1/admin` and behind sign-in, except `auth/*` and the public image route `/api/v1/media/:id/(full|thumb)`.

`auth/{csrf,me,login,2fa/verify,logout,forgot-password,reset-password,change-password,2fa/setup,2fa/enable,2fa/disable}` ·
`dashboard` · `search?q=` · `books` (GET with `q,status,categoryId,authorId,featured,sort,dir,page`; POST; GET/PATCH/DELETE `:id`) ·
`authors`, `categories` (CRUD) · `media` (GET, POST multipart, DELETE) · `users` (Super Admin) · `activity`.

## Not included yet

- The public pages still read their mock data. Switching them to the database means adding read-only public endpoints for published books.
- "Active users" on the dashboard counts staff who signed in within 30 days (the site has no customer accounts yet).
- Search uses `LIKE` matching, which is fine for thousands of books; add a MySQL `FULLTEXT` index if the catalogue grows much larger.
