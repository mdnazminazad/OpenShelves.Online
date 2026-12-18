import { execSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
// node scripts/deploy.mjs --staging   builds in staging mode and uploads to the staging site (see DEPLOYMENT.md):
// it uses .deploy.staging.env, never commits or pushes, and marks the copy as not to be indexed.
const STAGING = process.argv.includes('--staging');
const ENV_NAME = STAGING ? '.deploy.staging.env' : '.deploy.env';
const ENV_FILE = path.join(ROOT_DIR, ENV_NAME);

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd: ROOT_DIR, stdio: 'inherit' });
}

function loadDeployEnv() {
  if (!fs.existsSync(ENV_FILE)) {
    throw new Error(
      `Missing ${ENV_NAME} file. Copy .deploy.env.example to ${ENV_NAME} and set your FTP credentials.`
    );
  }
  const env = {};
  for (const rawLine of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    env[key] = val;
  }
  if (!env.FTP_HOST || !env.FTP_USER || !env.FTP_PASS || env.FTP_PASS === 'REPLACE_WITH_SCOPED_FTP_PASSWORD') {
    throw new Error('Incomplete FTP credentials in .deploy.env.');
  }
  return {
    host: env.FTP_HOST,
    port: Number(env.FTP_PORT || '21'),
    user: env.FTP_USER,
    pass: env.FTP_PASS,
    // optional remote folder inside the FTP login root (the website's document root)
    dir: (env.FTP_DIR || '').replace(/\/+$/, ''),
  };
}

function ensureEnvIgnored() {
  if (!fs.existsSync(ENV_FILE)) return;
  try {
    execSync(`git check-ignore -q ${ENV_NAME}`, { cwd: ROOT_DIR, stdio: 'ignore' });
  } catch {
    throw new Error(`Safety check failed: ${ENV_NAME} is NOT ignored by Git! Aborting push.`);
  }
}

function listFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listFiles(full));
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

class FtpClient {
  constructor() {
    this.sock = null;
    this.buf = '';
    this.waiter = null;
  }

  attach(sock) {
    this.sock = sock;
    this.buf = '';
    sock.setEncoding('utf8');
    sock.on('data', (chunk) => {
      this.buf += chunk;
      this.tryResolve();
    });
    sock.on('error', (err) => {
      if (this.waiter) {
        const { reject } = this.waiter;
        this.waiter = null;
        reject(err);
      }
    });
  }

  detach(sock) {
    sock.removeAllListeners('data');
    sock.removeAllListeners('error');
  }

  tryResolve() {
    if (!this.waiter) return;
    const lines = this.buf.split(/\r?\n/);
    const complete = lines.slice(0, -1);
    for (let i = 0; i < complete.length; i++) {
      const m = complete[i].match(/^(\d{3}) (.*)$/);
      if (m) {
        const consumed = complete.slice(0, i + 1).join('\r\n');
        this.buf = lines.slice(i + 1).join('\r\n');
        const { resolve } = this.waiter;
        this.waiter = null;
        resolve({ code: Number(m[1]), text: consumed });
        return;
      }
    }
  }

  readReply() {
    return new Promise((resolve, reject) => {
      this.waiter = { resolve, reject };
      this.tryResolve();
    });
  }

  async cmd(line) {
    this.sock.write(`${line}\r\n`);
    return this.readReply();
  }
}

async function openDataSocket(client, host, tlsCtrl) {
  const pasv = await client.cmd('PASV');
  const m = pasv.text.match(/\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/);
  if (!m) throw new Error(`Invalid PASV response: ${pasv.text}`);
  const dataHost = `${m[1]}.${m[2]}.${m[3]}.${m[4]}`;
  const dataPort = Number(m[5]) * 256 + Number(m[6]);

  const rawData = net.connect(dataPort, dataHost);
  await new Promise((res, rej) => {
    rawData.once('connect', res);
    rawData.once('error', rej);
  });
  return { rawData, host, tlsCtrl };
}

async function listRemoteDir(client, host, tlsCtrl, remoteDir) {
  const { rawData } = await openDataSocket(client, host, tlsCtrl);
  const nlst = await client.cmd(`NLST ${remoteDir}`);
  if (nlst.code >= 400) {
    rawData.destroy();
    return [];
  }
  const tlsData = tls.connect({
    socket: rawData,
    servername: host,
    session: tlsCtrl.getSession(),
  });
  let listing = '';
  tlsData.setEncoding('utf8');
  tlsData.on('data', (chunk) => {
    listing += chunk;
  });
  await new Promise((res, rej) => {
    tlsData.once('end', res);
    tlsData.once('error', rej);
  });
  await client.readReply();
  return listing
    .split(/\r?\n/)
    .map((s) => path.posix.basename(s.trim()))
    .filter((s) => s && s !== '.' && s !== '..');
}

async function uploadToServer({ host, port, user, pass, dir }) {
  const base = dir || '';
  const remote = (rel) => `${base}/${rel}`;
  console.log(`\nConnecting via explicit FTPS to ${host}:${port} as ${user}${base ? ` (folder ${base})` : ''}...`);
  const client = new FtpClient();

  const rawCtrl = net.connect(port, host);
  await new Promise((res, rej) => {
    rawCtrl.once('connect', res);
    rawCtrl.once('error', rej);
  });
  client.attach(rawCtrl);

  const greet = await client.readReply();
  if (greet.code !== 220) throw new Error(`Bad FTP greeting: ${greet.text}`);

  const auth = await client.cmd('AUTH TLS');
  if (auth.code !== 234) throw new Error(`AUTH TLS failed: ${auth.text}`);

  client.detach(rawCtrl);
  const tlsCtrl = tls.connect({ socket: rawCtrl, servername: host });
  await new Promise((res, rej) => {
    tlsCtrl.once('secureConnect', res);
    tlsCtrl.once('error', rej);
  });
  client.attach(tlsCtrl);

  const uRes = await client.cmd(`USER ${user}`);
  if (uRes.code !== 331) throw new Error(`USER failed: ${uRes.text}`);
  const pRes = await client.cmd(`PASS ${pass}`);
  if (pRes.code !== 230) throw new Error(`PASS failed: ${pRes.text}`);

  for (const c of ['PBSZ 0', 'PROT P', 'TYPE I']) {
    const r = await client.cmd(c);
    if (r.code >= 400) throw new Error(`${c} failed: ${r.text}`);
  }

  const existingAssets = await listRemoteDir(client, host, tlsCtrl, remote('assets'));

  const files = listFiles(DIST_DIR);
  const dirs = new Set(
    files
      .map((f) => path.relative(DIST_DIR, path.dirname(f)).replaceAll('\\', '/'))
      .filter((d) => d && d !== '.')
  );

  for (const d of dirs) {
    await client.cmd(`MKD ${remote(d)}`);
  }

  let uploaded = 0;
  for (const file of files) {
    const rel = path.relative(DIST_DIR, file).replaceAll('\\', '/');
    // The hosting's own .htaccess is never replaced: cPanel's Node.js app manager writes the lines that connect the domain to the
    // API and admin into it, and overwriting it takes them down. Pass --with-htaccess to upload ours on purpose.
    if (rel === '.htaccess' && !process.argv.includes('--with-htaccess')) {
      console.log('Skipping .htaccess (the one on the server is kept; use --with-htaccess to replace it).');
      continue;
    }
    const { rawData } = await openDataSocket(client, host, tlsCtrl);

    const storPre = await client.cmd(`STOR ${remote(rel)}`);
    if (storPre.code !== 150 && storPre.code !== 125) {
      rawData.destroy();
      throw new Error(`STOR ${rel} failed: ${storPre.text}`);
    }

    const tlsData = tls.connect({
      socket: rawData,
      servername: host,
      session: tlsCtrl.getSession(),
    });
    await new Promise((res, rej) => {
      tlsData.once('secureConnect', res);
      tlsData.once('error', rej);
    });

    const data = fs.readFileSync(file);
    await new Promise((res, rej) => {
      tlsData.once('error', rej);
      tlsData.end(data, res);
    });

    const done = await client.readReply();
    if (done.code !== 226 && done.code !== 250) {
      throw new Error(`Transfer finish failed for ${rel}: ${done.text}`);
    }
    uploaded++;
    if (uploaded % 20 === 0 || uploaded === files.length) {
      console.log(`Uploaded ${uploaded}/${files.length} (${rel})`);
    }
  }

  // Remove stale hashed Vite bundles from /assets while keeping new ones
  const currentAssetNames = new Set(
    fs.existsSync(path.join(DIST_DIR, 'assets'))
      ? fs.readdirSync(path.join(DIST_DIR, 'assets'))
      : []
  );
  for (const remoteAsset of existingAssets) {
    if (!currentAssetNames.has(remoteAsset) && /^index-.*\.(js|css)$/.test(remoteAsset)) {
      const delRes = await client.cmd(`DELE ${remote(`assets/${remoteAsset}`)}`);
      console.log(`Removed stale asset /assets/${remoteAsset}: ${delRes.text}`);
    }
  }

  await client.cmd('QUIT');
  tlsCtrl.end();
  console.log(`FTPS upload complete (${uploaded} files).`);
}

/** a staging copy must never be indexed: a robots.txt that disallows everything, and a noindex tag */
function markStagingBuild() {
  fs.writeFileSync(path.join(DIST_DIR, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  const index = path.join(DIST_DIR, 'index.html');
  const html = fs.readFileSync(index, 'utf8');
  if (!html.includes('name="robots"')) {
    fs.writeFileSync(index, html.replace('<head>', '<head>\n    <meta name="robots" content="noindex, nofollow" />'));
  }
  const sitemap = path.join(DIST_DIR, 'sitemap.xml');
  if (fs.existsSync(sitemap)) fs.rmSync(sitemap);
}

function commitAndPush() {
  console.log('\n2/4 Checking Git status and pushing to origin...');
  const status = execSync('git status --porcelain', { cwd: ROOT_DIR, encoding: 'utf8' }).trim();
  if (status) {
    const customMsg = process.argv.slice(2).filter((a) => !a.startsWith('--')).join(' ').trim();
    const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const commitMsg = customMsg || `Deploy update ${stamp}`;
    run('git add -A');
    ensureEnvIgnored();
    execSync(`git commit -m ${JSON.stringify(commitMsg)}`, { cwd: ROOT_DIR, stdio: 'inherit' });
  } else {
    console.log('Working tree clean — nothing new to commit.');
  }

  const branch = execSync('git branch --show-current', { cwd: ROOT_DIR, encoding: 'utf8' }).trim() || 'main';
  run(`git push -u origin ${branch}`);
}

async function main() {
  const ftpConfig = loadDeployEnv();
  ensureEnvIgnored();

  console.log(`1/4 Running lint and ${STAGING ? 'staging' : 'production'} build...`);
  run('npm run lint');
  run(STAGING ? 'npm run build -- --mode staging' : 'npm run build');
  if (STAGING) markStagingBuild();

  if (STAGING) console.log('\n2/4 Staging: nothing is committed or pushed.');
  else if (process.argv.includes('--no-git')) console.log('\n2/4 --no-git: nothing is committed or pushed.');
  else commitAndPush();

  console.log(`\n3/4 Uploading dist/ to the ${STAGING ? 'STAGING' : 'live'} server...`);
  await uploadToServer(ftpConfig);

  console.log(STAGING ? '\n4/4 All done! The staging copy is updated (it is not the live site).' : '\n4/4 All done! Live at https://openshelves.online/');
}

main().catch((err) => {
  console.error(`\n[ERROR] ${err.message}`);
  process.exit(1);
});
