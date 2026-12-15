/**
 * Builds ONE upload for a hosting account that can run Node.js (cPanel "Setup Node.js App"):
 * the public website, /admin and the API together, in a single folder and a single zip.
 *
 *   npm run bundle:host
 *
 * Output: hosting-bundle/ (the folder) and hosting-bundle.zip. Nothing is uploaded or committed.
 * See DEPLOYMENT.md, "Everything on one hosting account".
 */
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SERVER = path.join(ROOT, 'server');
const OUT = path.join(ROOT, 'hosting-bundle');
const ZIP = path.join(ROOT, 'hosting-bundle.zip');

function run(cmd, cwd = ROOT, env = {}) {
  console.log(`\n> ${cmd}${cwd === ROOT ? '' : `   (in ${path.relative(ROOT, cwd)})`}`);
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
}
const copy = (from, to) => fs.cpSync(from, to, { recursive: true });
const write = (rel, text) => fs.writeFileSync(path.join(OUT, rel), text);

console.log('1/4 Building the website (it will call the API on its own address)...');
// an empty API address makes the site use relative /api URLs: same host, no CORS, first-party cookies
run('npm run build', ROOT, { VITE_API_URL: '', VITE_ADMIN_API_URL: '' });

console.log('\n2/4 Building the server...');
if (!fs.existsSync(path.join(SERVER, 'node_modules'))) run('npm ci', SERVER);
fs.rmSync(path.join(SERVER, 'dist'), { recursive: true, force: true });
run('npm run build', SERVER);

console.log('\n3/4 Assembling hosting-bundle/ ...');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
copy(path.join(ROOT, 'dist'), path.join(OUT, 'site'));
fs.rmSync(path.join(OUT, 'site', 'sitemap.xml'), { force: true }); // the server builds a live one at /sitemap.xml
copy(path.join(SERVER, 'dist'), path.join(OUT, 'dist'));
write('dist/package.json', '{ "type": "module" }\n'); // the compiled server is ES modules; the startup file next to it is not
copy(path.join(SERVER, 'migrations'), path.join(OUT, 'migrations'));

const serverPkg = JSON.parse(fs.readFileSync(path.join(SERVER, 'package.json'), 'utf8'));
const pkg = {
  name: 'openshelves-host',
  private: true,
  version: serverPkg.version,
  main: 'app.js',
  engines: serverPkg.engines,
  scripts: {
    start: 'node app.js',
    migrate: 'node --env-file-if-exists=.env dist/db/migrate.js',
    'admin:create': 'node --env-file-if-exists=.env dist/scripts/create-admin.js',
    backup: 'node --env-file-if-exists=.env dist/scripts/backup.js',
    restore: 'node --env-file-if-exists=.env dist/scripts/restore.js',
  },
  dependencies: serverPkg.dependencies,
};
write('package.json', `${JSON.stringify(pkg, null, 2)}\n`);
if (fs.existsSync(path.join(SERVER, 'package-lock.json'))) copy(path.join(SERVER, 'package-lock.json'), path.join(OUT, 'package-lock.json'));

// the file cPanel's "Application startup file" points at (a plain CommonJS file, which Passenger can always load)
write(
  'app.js',
  `'use strict';
// Startup file for cPanel "Setup Node.js App". It reads .env, points the server at the website folder, then starts it.
const path = require('node:path');

process.chdir(__dirname);
try {
  process.loadEnvFile(path.join(__dirname, '.env')); // values set in cPanel itself win over this file
} catch (err) {
  if (err.code !== 'ENOENT') console.error('Could not read .env:', err.message);
}
if (!process.env.NODE_ENV) process.env.NODE_ENV = 'production';
if (!process.env.SITE_DIR) process.env.SITE_DIR = path.join(__dirname, 'site');
if (!process.env.UPLOAD_DIR) process.env.UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!process.env.BACKUP_DIR) process.env.BACKUP_DIR = path.join(__dirname, 'backups');

import('./dist/server.js').catch((err) => {
  console.error('OpenShelves failed to start:', err);
  process.exit(1);
});
`,
);

write(
  'env.template',
  `# Copy this file to ".env" (same folder as app.js) and fill in the CHANGE_ME values. Never share or upload it elsewhere.
# Keep ENCRYPTION_KEY the same forever: it protects the admins' two-step codes. A new key would lock them out.

NODE_ENV=production
APP_ENV=production

# the address people use for the site, with https and no trailing slash
APP_URL=https://openshelves.online
ALLOWED_ORIGINS=https://openshelves.online

# the hosting's web server ends HTTPS in front of this app, and your hosting redirects http to https
TRUST_PROXY=true
REQUIRE_HTTPS=false

# cPanel > MySQL Databases: create a database and a user, give the user all privileges, then
# mysql://USER:PASSWORD@localhost:3306/DATABASE   (a password with symbols must be URL-encoded: @ is %40, # is %23)
DATABASE_URL=mysql://CHANGE_ME_USER:CHANGE_ME_PASSWORD@localhost:3306/CHANGE_ME_DATABASE

ENCRYPTION_KEY=${randomBytes(32).toString('hex')}

# password-reset emails: cPanel > Email Accounts, create no-reply@yourdomain, and use its details
SMTP_HOST=mail.openshelves.online
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=no-reply@openshelves.online
SMTP_PASS=CHANGE_ME
MAIL_FROM=OpenShelves <no-reply@openshelves.online>

# AUTO_MIGRATE builds the database tables on start-up and later applies only the NEW ones after an update. Leave it true.
# INITIAL_ADMIN_* creates a Super Admin if nobody has that email yet (an existing account is never changed).
# After you have signed in once, delete the three INITIAL_ADMIN lines (they hold a password).
AUTO_MIGRATE=true
INITIAL_ADMIN_EMAIL=
INITIAL_ADMIN_NAME=Admin
INITIAL_ADMIN_PASSWORD=

# kind to shared hosting (raise these on a bigger plan)
DOC_WORKERS=1
PDF_MAX_MB=50
COMIC_MAX_MB=100
COMIC_WORKERS=1
COMIC_OCR=false
`,
);

write(
  'READ-ME-FIRST.txt',
  `OpenShelves / OpenShelves: website + admin + API in one folder.

1. Upload this whole folder (or hosting-bundle.zip, then Extract) to your hosting account, OUTSIDE public_html, for example /home/<you>/openshelves-app
2. cPanel > Setup Node.js App > Create Application: Node 22, Production, Application root = that folder,
   Application URL = your domain, Application startup file = app.js
3. Copy env.template to .env and fill it in. Then press "Run NPM Install" and "Restart".

The full step-by-step guide is DEPLOYMENT.md in the project: "Everything on one hosting account".
`,
);

console.log('\n4/4 Creating hosting-bundle.zip ...');
fs.rmSync(ZIP, { force: true });
try {
  // bsdtar (built into Windows 10+, macOS and Linux) writes a zip with forward-slash paths, which Linux hosting needs
  execSync(`tar -a -c -f "${ZIP}" -C "${OUT}" .`, { stdio: 'inherit' });
} catch {
  console.warn('Could not create the zip (no "tar" found). Upload the hosting-bundle folder instead.');
}

const mb = (p) => (fs.statSync(p).size / 1048576).toFixed(1);
console.log(`\nDone.\n  Folder: ${OUT}\n  Zip:    ${fs.existsSync(ZIP) ? `${ZIP} (${mb(ZIP)} MB)` : '(not created)'}\nNext: DEPLOYMENT.md > "Everything on one hosting account".`);
