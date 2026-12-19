import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIGNALS, matches } from '../src/signals.js';
import { STATUS_PAGE, VENDORS } from '../src/vendors.js';
import { formatText, printable, publicAddress, scan as scanFolder, signupLink, toPosix } from '../src/scan.js';
import { offerAllowed, parseArgs } from '../src/cli.js';

const BIN = fileURLToPath(new URL('../bin/12happy.js', import.meta.url));
const PRELOAD = fileURLToPath(new URL('./no-network.cjs', import.meta.url));
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

/** A project folder in the temp directory, with the files given (path => text). */
function project(files, t) {
  const dir = mkdtempSync(join(tmpdir(), 'scan-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  t?.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Runs the scan with the network switched off: any request throws, and the files opened are logged. */
function scan(dir, args = [], env = {}, cwd = dir) {
  const openLog = join(dir, '..', `opened-${Math.random().toString(36).slice(2)}.log`);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['-r', PRELOAD, BIN, 'scan', ...args], {
      // Node reads the package.json of the working folder to find the preload, so a test of a broken one runs from elsewhere.
      cwd,
      env: { PATH: process.env.PATH, SCAN_OPEN_LOG: openLog, ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => {
      const opened = existsSync(openLog) ? readFileSync(openLog, 'utf8').split('\n').filter(Boolean) : [];
      rmSync(openLog, { force: true });
      resolve({ code, stdout, stderr, opened });
    });
  });
}

const json = (r) => JSON.parse(r.stdout);

// ------------------------------------------------------------------ what it finds

test('Stripe and Supabase in package.json: both listed, with their pages and the evidence', async (t) => {
  const dir = project({
    'package.json': JSON.stringify({ name: 'shop', homepage: 'https://shop.acme.dev/about', dependencies: { stripe: '^14', '@supabase/supabase-js': '^2', react: '^18' }, devDependencies: { vitest: '^1' } }),
  }, t);
  const r = await scan(dir, ['--no-offer']);

  assert.equal(r.code, 0);
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /Stripe {2}stripe in package\.json\n {4}https:\/\/www\.12hpy\.com\/status\/stripe/);
  assert.match(r.stdout, /Supabase {2}@supabase\/supabase-js in package\.json\n {4}https:\/\/www\.12hpy\.com\/status\/supabase/);
  assert.match(r.stdout, /https:\/\/shop\.acme\.dev {2}package\.json/);
  assert.doesNotMatch(r.stdout, /react|vitest/);

  const j = json(await scan(dir, ['--json']));
  assert.deepEqual(j.services.map((s) => s.slug).sort(), ['npm', 'stripe', 'supabase']);
  assert.deepEqual(j.services.find((s) => s.slug === 'stripe').evidence, [{ file: 'package.json', entry: 'stripe' }]);
  assert.equal(j.services.find((s) => s.slug === 'stripe').page, `${STATUS_PAGE}stripe`);
});

test('a PHP project: stripe/stripe-php in composer.json', async (t) => {
  const dir = project({ 'composer.json': JSON.stringify({ homepage: 'https://acme.dev', require: { php: '^8.2', 'stripe/stripe-php': '^13' }, 'require-dev': { 'sentry/sentry': '^4' }, support: { url: 'https://help.acme.dev/contact?x=1' } }) }, t);
  const j = json(await scan(dir, ['--json']));

  assert.deepEqual(j.services.map((s) => s.slug).sort(), ['sentry', 'stripe']);
  assert.deepEqual(j.addresses.map((a) => a.url).sort(), ['https://acme.dev', 'https://help.acme.dev']);
});

test('a Python project: requirements with extras, comments and options, and pyproject', async (t) => {
  const dir = project({
    'requirements.txt': '# the app\nsentry-sdk[flask]==1.40.0\n-r base.txt\nStripe>=7 ; python_version > "3.8"\ngit+https://github.com/x/y.git\nopenai\n',
    'requirements-dev.txt': 'pytest\ntwilio==8.0\n',
    'pyproject.toml': '[project]\nname = "x"\ndependencies = [\n  "boto3>=1.34",\n  "supabase[async]>=2",\n  "requests",\n]\n\n[project.optional-dependencies]\nai = ["anthropic>=0.20"]\n\n[tool.poetry.dependencies]\npython = "^3.11"\npostHog = "^3"\n',
  }, t);
  const j = json(await scan(dir, ['--json']));

  assert.deepEqual(j.services.map((s) => s.slug).sort(), ['aws', 'claude', 'openai', 'posthog', 'sentry', 'stripe', 'supabase', 'twilio']);
  assert.deepEqual(j.services.find((s) => s.slug === 'sentry').evidence, [{ file: 'requirements.txt', entry: 'sentry-sdk' }]);
  assert.deepEqual(j.services.find((s) => s.slug === 'aws').evidence, [{ file: 'pyproject.toml', entry: 'boto3' }]);
});

test('a compose file: Docker Hub images, a vendor image, and the hosts of Traefik and nginx-proxy', async (t) => {
  const dir = project({
    'docker-compose.yml': [
      'services:',
      '  web:',
      '    image: ghcr.io/acme/web:1.2',
      '    labels:',
      '      - "traefik.http.routers.web.rule=Host(`app.acme.dev`) || Host(`www.acme.dev`, `acme.dev`)"',
      '    environment:',
      '      - VIRTUAL_HOST=shop.acme.dev,api.acme.dev',
      '      - LETSENCRYPT_HOST=shop.acme.dev',
      '  db:',
      '    image: postgres:16',
      '  vpn:',
      '    image: "tailscale/tailscale@sha256:abc"',
    ].join('\n'),
  }, t);
  const j = json(await scan(dir, ['--json']));

  assert.deepEqual(j.services.map((s) => s.slug).sort(), ['docker-hub', 'tailscale']);
  assert.deepEqual(j.services.find((s) => s.slug === 'docker-hub').evidence, [{ file: 'docker-compose.yml', entry: 'postgres' }, { file: 'docker-compose.yml', entry: 'tailscale/tailscale' }]);
  assert.deepEqual(j.addresses.map((a) => a.url).sort(), ['https://acme.dev', 'https://api.acme.dev', 'https://app.acme.dev', 'https://shop.acme.dev', 'https://www.acme.dev']);
});

test('a Vercel config only: Vercel is listed from the file, its aliases and absolute destinations are the addresses', async (t) => {
  const dir = project({
    'vercel.json': JSON.stringify({ alias: ['acme.dev', 'https://www.acme.dev'], redirects: [{ source: '/a', destination: '/b' }, { source: '/x', destination: 'https://docs.acme.dev/$1?t=1' }], rewrites: [{ source: '/api/(.*)', destination: 'https://api.acme.dev/$1' }] }),
  }, t);
  const j = json(await scan(dir, ['--json']));

  assert.deepEqual(j.services.map((s) => [s.slug, s.evidence]), [['vercel', [{ file: 'vercel.json', entry: 'vercel.json' }]]]);
  assert.deepEqual(j.addresses.map((a) => a.url).sort(), ['https://acme.dev', 'https://api.acme.dev', 'https://docs.acme.dev', 'https://www.acme.dev']);
});

test('netlify.toml: Netlify from the file, absolute redirect targets as addresses', async (t) => {
  const dir = project({ 'netlify.toml': '[build]\n  command = "npm run build"\n\n[[redirects]]\n  from = "/old"\n  to = "https://blog.acme.dev/new"\n  status = 301\n\n[[redirects]]\n  from = "/a"\n  to = "/b"\n' }, t);
  const j = json(await scan(dir, ['--json']));

  assert.deepEqual(j.services.map((s) => s.slug), ['netlify']);
  assert.deepEqual(j.addresses.map((a) => a.url), ['https://blog.acme.dev']);
});

test('a monorepo is read to depth 2, and no deeper', async (t) => {
  const dir = project({
    'package.json': JSON.stringify({ name: 'root' }),
    'apps/web/package.json': JSON.stringify({ dependencies: { stripe: '1' } }),
    'apps/api/package.json': JSON.stringify({ dependencies: { twilio: '1' } }),
    'apps/api/services/package.json': JSON.stringify({ dependencies: { openai: '1' } }),
    'apps/api/services/auth/package.json': JSON.stringify({ dependencies: { '@sentry/node': '1' } }),
  }, t);
  const j = json(await scan(dir, ['--json']));

  assert.deepEqual(j.files.sort(), ['apps/api/package.json', 'apps/web/package.json', 'package.json']);
  assert.deepEqual(j.services.map((s) => s.slug).sort(), ['npm', 'stripe', 'twilio']);
});

test('build output and dependencies are not read', async (t) => {
  const dir = project({
    'node_modules/stripe/package.json': JSON.stringify({ dependencies: { openai: '1' } }),
    'vendor/x/composer.json': JSON.stringify({ require: { 'stripe/stripe-php': '1' } }),
    'dist/package.json': JSON.stringify({ dependencies: { twilio: '1' } }),
    '.venv/requirements.txt': 'openai\n',
  }, t);
  const j = json(await scan(dir, ['--json']));

  assert.deepEqual(j.files, []);
});

test('an empty folder: a clear message, exit 0', async (t) => {
  const dir = project({}, t);
  const r = await scan(dir);

  assert.equal(r.code, 0);
  assert.match(r.stdout, /No project files found here/);
  assert.equal(json(await scan(dir, ['--json'])).services.length, 0);
});

test('a project with files but nothing to say says so', async (t) => {
  const dir = project({ 'requirements.txt': 'requests\n' }, t);

  assert.match((await scan(dir)).stdout, /Read 1 project file: no public address and no service we check\./);
});

// ------------------------------------------------------------------ what it will not do

test('invalid JSON, a JSON array, and a file of 2 MB are skipped, with no crash and no false signal', async (t) => {
  const dir = project({
    'package.json': '{ "dependencies": { "stripe": ',
    'composer.json': '[1, 2]',
    'vercel.json': JSON.stringify({ padding: 'x'.repeat(2 * 1024 * 1024) }),
    'requirements.txt': 'openai\n',
  }, t);
  const r = await scan(dir, [dir, '--json'], {}, tmpdir());
  const j = json(r);

  assert.equal(r.code, 0);
  assert.deepEqual(j.files, ['requirements.txt']);
  assert.equal(j.skipped_files, 3);
  // A broken package.json is no evidence of npm, and the big vercel.json no evidence of Vercel.
  assert.deepEqual(j.services.map((s) => s.slug), ['openai']);
  assert.match((await scan(dir, [dir], {}, tmpdir())).stdout, /3 files skipped \(too big, or not readable\)\./);
});

test('a symlink out of the folder is not followed', async (t) => {
  const outside = project({ 'package.json': JSON.stringify({ dependencies: { stripe: '1' } }), 'sub/package.json': JSON.stringify({ dependencies: { twilio: '1' } }) }, t);
  const dir = project({ 'requirements.txt': 'openai\n' }, t);
  try {
    symlinkSync(join(outside, 'package.json'), join(dir, 'package.json'));
    symlinkSync(outside, join(dir, 'linked'), 'junction');
  } catch (error) {
    t.skip(`this system does not let a test make a symlink (${error.code})`);
    return;
  }
  const j = json(await scan(dir, ['--json']));

  assert.deepEqual(j.files, ['requirements.txt']);
  assert.deepEqual(j.services.map((s) => s.slug), ['openai']);
});

test('a .env file is never opened, never shown, and an env_file is not followed', async (t) => {
  const SECRET = 'sk_live_NEVER_PRINT_THIS_4eC39HqLyjWDarjtT1zdp7dc';
  const dir = project({
    '.env': `STRIPE_SECRET_KEY=${SECRET}\nWEBHOOK=https://hooks.secret-host.example.org/T000/B000/XXXX\nPUBLIC=https://secret-site.acme.dev\n`,
    '.env.production': `TOKEN=${SECRET}\n`,
    'apps/web/.env.local': `TOKEN=${SECRET}\n`,
    'docker-compose.yml': 'services:\n  web:\n    image: node:20\n    env_file:\n      - .env\n      - .env.production\n',
    'package.json': JSON.stringify({ dependencies: { stripe: '1' } }),
    '.git/config': `[remote "origin"]\n\turl = https://user:${SECRET}@github.com/acme/x.git\n`,
    'server.key': SECRET,
    'cert.pem': SECRET,
  }, t);
  const r = await scan(dir);
  const j = await scan(dir, ['--json']);

  for (const out of [r, j]) {
    assert.equal(out.code, 0);
    assert.doesNotMatch(out.stdout + out.stderr, /sk_live|NEVER_PRINT|secret-host|secret-site|hooks\./);
    // Not just not shown: not opened.
    assert.deepEqual(out.opened.filter((p) => /[\\/]\.env|[\\/]\.git[\\/]|\.key$|\.pem$/.test(p)), []);
    assert.ok(out.opened.some((p) => p.endsWith('package.json')), 'the log sees the files that are opened');
  }
});

test('what a file says cannot drive the terminal: no ESC, OSC or BEL reaches the text output', async (t) => {
  const evil = 'evil\u001b]0;pwned\u0007\u001b[2J\u001b[31m\u009b0m\u0000\u007f';
  const dir = project({
    'docker-compose.yml': `services:\n  a:\n    image: ${evil}\n  b:\n    image: tailscale/tailscale\n`,
    'package.json': JSON.stringify({ dependencies: { [`@stripe/${evil}`]: '1', stripe: '1' } }),
  }, t);
  const r = await scan(dir);
  const control = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;

  assert.equal(r.code, 0);
  assert.doesNotMatch(r.stdout, control);
  assert.doesNotMatch(r.stderr, control);
  // The words are still there, as plain text; only the characters that act are gone.
  assert.match(r.stdout, /evil\]0;pwned\[2J\[31m0m in package\.json|@stripe\/evil\]0;pwned/);
  // JSON escapes them as it always did.
  const j = await scan(dir, ['--json']);
  assert.doesNotMatch(j.stdout, control);
  assert.ok(json(j).services.some((s) => s.evidence.some((e) => e.entry.includes('\u001b'))));
  // The folder argument in an error message is printed the same way.
  assert.doesNotMatch((await scan(dir, ['no\u001b[2Jfolder'])).stderr, control);
  assert.equal(printable('a\u001b[1mb\u0007c\td\ne'), 'a[1mbcde');
});

test('a very long line cannot make a pattern slow: 200,000 characters of every awkward shape finish in under a second', () => {
  const big = 200_000;
  const shapes = {
    'requirements.txt': [' '.repeat(big), 'a'.repeat(big), `stripe[${'x'.repeat(big)}`, '\n'.repeat(big)],
    'pyproject.toml': ['[project]\ndependencies = [\n' + ' '.repeat(big) + '#', '[project]\ndependencies = ["a' + 'a'.repeat(big), '[project]\ndependencies = [' + '"a"'.repeat(big / 3), `[${'['.repeat(big)}`, '[[' + ' '.repeat(2040) + 'x', ('[[' + ' '.repeat(2040) + 'x\n').repeat(500), '[[' + ' '.repeat(big) + 'x', '[project]\n' + ' \t'.repeat(big / 2) + '#'.repeat(10)],
    'docker-compose.yml': ['image:' + ' '.repeat(big), ' '.repeat(big) + 'image: x', 'Host(' .repeat(big / 5), 'VIRTUAL_HOST' + ' '.repeat(big) + '=', '\n'.repeat(big), 'image: "' + 'a'.repeat(big)],
    'netlify.toml': ['to' + ' '.repeat(big) + '= "', ' '.repeat(big) + 'to = "https://a.acme.dev"', '\n \t'.repeat(big / 3), 'to = "' + 'h'.repeat(big)],
  };

  for (const [name, bodies] of Object.entries(shapes)) {
    for (const body of bodies) {
      const dir = project({ [name]: body });
      const start = Date.now();
      scanFolder(dir);
      const took = Date.now() - start;
      rmSync(dir, { recursive: true, force: true });
      assert.ok(took < 1000, `${name} (${body.slice(0, 20).replace(/\s/g, '_')}...) took ${took} ms`);
    }
  }
});

test('an address is printed as scheme and host: no user, password, port, path or token', async (t) => {
  const dir = project({
    'package.json': JSON.stringify({ homepage: 'https://admin:hunter2@shop.acme.dev:8443/secret/path?token=abc123#frag' }),
  }, t);
  const r = await scan(dir);
  const j = json(await scan(dir, ['--json']));

  assert.deepEqual(j.addresses, [{ url: 'https://shop.acme.dev', files: ['package.json'] }]);
  assert.doesNotMatch(r.stdout + JSON.stringify(j), /hunter2|admin|8443|secret\/path|abc123|frag/);
});

test('localhost, private, internal and placeholder addresses are dropped, and so are example.com, code hosts and the vendors\' own pages', () => {
  for (const raw of [
    'http://localhost:3000', 'https://app.localhost', 'http://127.0.0.1', 'http://10.0.0.5/x', 'http://172.16.4.4', 'http://192.168.1.10', 'http://169.254.169.254',
    'https://api.internal', 'https://db.local', 'https://x.test', 'https://${DOMAIN}/x', 'https://{{host}}', 'https://*.acme.dev', 'https://<host>', 'https://%HOST%',
    'https://example.com', 'https://www.example.org/x', 'https://api.example.net', 'https://github.com/acme/x', 'https://gitlab.com/x', 'https://www.npmjs.com/package/x',
    'https://status.stripe.com', 'https://www.cloudflarestatus.com/x', 'ftp://acme.dev', 'mailto:a@acme.dev', '/relative', 'acme.dev', 'https://singlelabel', null, 42, '',
  ]) {
    assert.equal(publicAddress(raw), null, String(raw));
  }
  assert.equal(publicAddress('http://shop.acme.dev/x'), 'http://shop.acme.dev');
  assert.equal(publicAddress('HTTPS://Shop.ACME.dev./x'), 'https://shop.acme.dev');
  assert.equal(publicAddress('https://203.0.114.7/x'), 'https://203.0.114.7');
});

test('at most 20 addresses, each with its file; the rest are counted', async (t) => {
  const aliases = Array.from({ length: 25 }, (_, i) => `site${String(i).padStart(2, '0')}.acme.dev`);
  const dir = project({ 'vercel.json': JSON.stringify({ alias: aliases }) }, t);
  const j = json(await scan(dir, ['--json']));
  const text = (await scan(dir)).stdout;

  assert.equal(j.addresses.length, 20);
  assert.equal(j.more_addresses, 5);
  assert.match(text, /Public addresses \(25\)/);
  assert.match(text, /and 5 more/);
});

test('the same address in two files is one address with both files', async (t) => {
  const dir = project({
    'package.json': JSON.stringify({ homepage: 'http://acme.dev' }),
    'apps/web/composer.json': JSON.stringify({ homepage: 'https://acme.dev/x' }),
  }, t);
  const j = json(await scan(dir, ['--json']));

  assert.deepEqual(j.addresses, [{ url: 'https://acme.dev', files: ['package.json', 'apps/web/composer.json'] }]);
});

test('a UTF-8 byte order mark in package.json is read past', async (t) => {
  const dir = project({ 'package.json': `\uFEFF${JSON.stringify({ dependencies: { stripe: '1' } })}` }, t);

  assert.ok(json(await scan(dir, ['--json'])).services.some((s) => s.slug === 'stripe'));
});

test('Windows paths: backslashes become slashes', () => {
  assert.equal(toPosix('apps\\web\\package.json'), 'apps/web/package.json');
});

// ------------------------------------------------------------------ no network

test('the network preload really stops a request (so the scans above prove something)', async () => {
  for (const code of [
    'await fetch("https://example.com")',
    'const http = await import("node:http"); http.get("http://example.com")',
    'const net = await import("node:net"); net.connect(80, "example.com")',
    'const dns = await import("node:dns"); dns.lookup("example.com", () => {})',
  ]) {
    const r = await new Promise((resolve) => {
      const child = spawn(process.execPath, ['-r', PRELOAD, '--input-type=module', '-e', code], { env: { PATH: process.env.PATH } });
      let stderr = '';
      child.stderr.on('data', (d) => (stderr += d));
      child.on('close', (c) => resolve({ code: c, stderr }));
    });
    assert.notEqual(r.code, 0, code);
    assert.match(r.stderr, /NETWORK:/, code);
  }
});

test('scan, check\'s own code path aside, calls nothing: no fetch, http, https, net or dns in the scan\'s source', () => {
  for (const file of ['../src/scan.js', '../src/signals.js', '../src/vendors.js']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\bfetch\(|node:(http|https|net|tls|dns|dgram|child_process)|\brequire\(/, file);
  }
});

// ------------------------------------------------------------------ the output

test('JSON: a fixed shape with a schema number, and no colour or offer in text when it is not a terminal', async (t) => {
  const dir = project({ 'package.json': JSON.stringify({ homepage: 'https://acme.dev', dependencies: { stripe: '1' } }) }, t);
  const j = json(await scan(dir, ['--json']));
  const text = (await scan(dir)).stdout;

  assert.deepEqual(Object.keys(j), ['schema', 'scanned', 'files', 'addresses', 'more_addresses', 'services', 'skipped_files']);
  assert.equal(j.schema, 1);
  assert.equal(j.scanned, '.');
  assert.deepEqual(Object.keys(j.services[0]), ['slug', 'name', 'category', 'page', 'official_url', 'evidence']);
  assert.doesNotMatch(text, /\u001b\[/);
  // Piped, so no offer line even without --no-offer.
  assert.doesNotMatch(text, /Watch .* free/);
});

test('the offer: one plain line, the sign-up link and the addresses to add; no token, nothing asked', () => {
  const result = { files: ['package.json'], addresses: [{ url: 'https://acme.dev', files: ['package.json'] }, { url: 'https://api.acme.dev', files: ['package.json'] }], more: 0, vendors: [], skipped: 0 };
  const text = formatText(result, { offer: true, signup: 'https://app.12hpy.com/signup' });
  const last = text.split('\n').pop();

  assert.match(last, /^Watch acme\.dev, api\.acme\.dev free, with email alerts: create an account at https:\/\/app\.12hpy\.com\/signup\?utm_source=cli&utm_medium=terminal&utm_campaign=npx-scan and add the addresses above\.$/);
  assert.doesNotMatch(text, /claim|token|\?\s*$/);
  assert.doesNotMatch(formatText(result, { offer: false }), /Watch /);
  assert.equal(signupLink('https://app.12hpy.com/signup'), 'https://app.12hpy.com/signup?utm_source=cli&utm_medium=terminal&utm_campaign=npx-scan');
  assert.match(formatText({ ...result, addresses: [] }, { offer: true }).split('\n').pop(), /^Watch your own site free, with email alerts: https:\/\/app\.12hpy\.com\/signup\?/);
});

test('the offer follows check\'s rule: a terminal, no CI, no --json, no --no-offer', () => {
  const tty = { isTTY: true };
  assert.equal(offerAllowed({ offer: true, json: false }, {}, tty), true);
  assert.equal(offerAllowed({ offer: true, json: false }, { CI: 'true' }, tty), false);
  assert.equal(offerAllowed({ offer: true, json: false }, {}, { isTTY: false }), false);
  assert.equal(offerAllowed({ offer: false, json: false }, {}, tty), false);
  assert.equal(offerAllowed({ offer: true, json: true }, {}, tty), false);
});

// ------------------------------------------------------------------ the command

test('scan takes a folder, and a folder that is not one is a usage error', async (t) => {
  const dir = project({ 'package.json': JSON.stringify({ dependencies: { stripe: '1' } }) }, t);
  const here = await scan(dir, [dir.split(/[\\/]/).pop(), '--json'], {}, join(dir, '..'));
  const missing = await scan(dir, ['no-such-folder']);
  const file = await scan(dir, ['package.json']);
  const two = await scan(dir, ['a', 'b']);

  assert.equal(here.code, 0);
  assert.ok(json(here).services.some((s) => s.slug === 'stripe'));
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /Cannot read "no-such-folder" as a folder/);
  assert.equal(file.code, 2);
  assert.equal(two.code, 2);
  assert.match(two.stderr, /Scan one folder at a time/);
});

test('parseArgs keeps check\'s own wording for check', () => {
  assert.throws(() => parseArgs(['check', 'a', 'b']), /Check one URL at a time/);
  assert.equal(parseArgs(['scan', 'dir']).command, 'scan');
});

test('the version is 0.2.0 and --help names scan', async () => {
  assert.equal(VERSION, '0.2.0');
  const r = await new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, '--help'], { env: { PATH: process.env.PATH } });
    let stdout = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.on('close', () => resolve(stdout));
  });
  assert.match(r, /12happy scan \[folder\]/);
  assert.match(r, /makes no request of any kind, and never reads a \.env file/);
});

// ------------------------------------------------------------------ the data

test('every signal names a service in vendors.js, and every pattern is a name or a family', () => {
  const slugs = new Set(VENDORS.map((v) => v.slug));

  for (const [slug, signal] of Object.entries(SIGNALS)) {
    assert.ok(slugs.has(slug), `${slug} is in vendors.js`);
    for (const [ecosystem, patterns] of Object.entries(signal)) {
      assert.ok(['npm', 'composer', 'pip', 'image', 'file'].includes(ecosystem), `${slug}: ${ecosystem}`);
      for (const p of patterns) assert.match(p, ecosystem === 'file' ? /^[a-z.]+$/ : /^[a-z0-9@][a-z0-9@._/*-]*$/, `${slug}: ${p}`);
      // pip names are compared lower case with dashes, so they are written that way.
      if (ecosystem === 'pip') for (const p of patterns) assert.equal(p, p.toLowerCase().replace(/[_.]+/g, '-'), `${slug}: ${p}`);
    }
  }
  assert.ok(matches('@stripe/*', '@stripe/stripe-js'));
  assert.ok(!matches('stripe', 'stripe-js'));
  assert.ok(!matches('@stripe/*', 'stripe'));
});

test('vendors.js: a page link for each, https official addresses, names only', () => {
  assert.ok(VENDORS.length > 50);
  assert.equal(new Set(VENDORS.map((v) => v.slug)).size, VENDORS.length);
  for (const v of VENDORS) {
    assert.match(v.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(v.name && v.category);
    assert.ok(v.official_url === null || v.official_url.startsWith('https://'), v.slug);
    assert.deepEqual(Object.keys(v), ['slug', 'name', 'category', 'official_url']);
  }
  assert.equal(STATUS_PAGE, 'https://www.12hpy.com/status/');
  // Names identify a service and nothing more: no logo, no claim about reliability.
  assert.doesNotMatch(readFileSync(new URL('../src/vendors.js', import.meta.url), 'utf8').replace(/^\/\*[\s\S]*?\*\//, ''), /logo|reliab/i);
});

test('the scan writes nothing in the project', async (t) => {
  const dir = project({ 'package.json': JSON.stringify({ homepage: 'https://acme.dev' }), 'apps/web/requirements.txt': 'openai\n' }, t);
  const list = () => readdirSync(dir, { recursive: true }).sort();
  const before = list();
  await scan(dir);
  await scan(dir, ['--json']);

  assert.deepEqual(list(), before);
});
