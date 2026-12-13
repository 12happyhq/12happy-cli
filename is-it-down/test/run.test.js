import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { retag } from '../index.js';

const BIN = fileURLToPath(new URL('../bin/is-it-down.js', import.meta.url));
const OWN = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const POWERED = 'Powered by 12happy: https://www.12hpy.com/?ref=is-it-down';

const REGIONS_UP = [
  { code: 'ams', label: 'Amsterdam', up: true, status_code: 200, response_time_ms: 41, error: null },
  { code: 'nyc', label: 'New York', up: true, status_code: 200, response_time_ms: 22, error: null },
  { code: 'tlv', label: 'Tel Aviv', up: true, status_code: 200, response_time_ms: 231, error: null },
];
const REGIONS_ONE_DOWN = REGIONS_UP.map((r) => (r.code === 'tlv' ? { ...r, up: false, status_code: null, response_time_ms: null, error: 'timeout' } : r));

/** A stand-in for the 12happy API, as in the 12happy CLI's own tests. */
async function mockApi(regions) {
  const seen = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, ua: req.headers['user-agent'], body });
      const route = req.method === 'POST'
        ? { status: 202, body: { id: 'pre_abc', claim_token: 'chk_xyz', status: 'running', url: 'https://example.com/', host: 'example.com' } }
        : { status: 200, body: { id: 'pre_abc', status: 'done', url: 'https://example.com/', host: 'example.com', tls: { valid: true, days_left: 75 }, regions } };
      res.writeHead(route.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(route.body));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, seen, close: () => new Promise((r) => server.close(r)) };
}

function run(args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      env: { PATH: process.env.PATH, TWELVEHAPPY_POLL_MS: '20', TWELVEHAPPY_WAIT_MS: '2000', ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('the same check as 12happy: its request, its User-Agent, its output, exit 0, then the powered-by line', async () => {
  const api = await mockApi(REGIONS_UP);
  const r = await run(['example.com'], { TWELVEHAPPY_API: api.url });
  await api.close();
  assert.equal(r.code, 0);
  assert.match(r.stdout, /example\.com\s+up from all 3 locations/);
  assert.match(r.stdout, /Tel Aviv\s+up\s+200\s+231 ms/);
  assert.match(r.stdout, /SSL valid, 75 days left\./);
  assert.equal(r.stderr.trim(), POWERED);
  assert.deepEqual(JSON.parse(api.seen[0].body), { url: 'example.com' });
  assert.match(api.seen[0].ua, /^12happy-cli\//, 'the CLI pool and limits, unchanged');
});

test('one location down: exit 1, like 12happy', async () => {
  const api = await mockApi(REGIONS_ONE_DOWN);
  const r = await run(['example.com'], { TWELVEHAPPY_API: api.url });
  await api.close();
  assert.equal(r.code, 1);
  assert.match(r.stdout, /Tel Aviv\s+down/);
});

test('--json: stdout is only the JSON; the powered-by line is on stderr', async () => {
  const api = await mockApi(REGIONS_UP);
  const r = await run(['example.com', '--json'], { TWELVEHAPPY_API: api.url });
  await api.close();
  assert.equal(r.code, 0);
  assert.equal(JSON.parse(r.stdout).locations.length, 3);
  assert.equal(r.stderr.trim(), POWERED);
});

test('`is-it-down check <url>` works too', async () => {
  const api = await mockApi(REGIONS_UP);
  const r = await run(['check', 'example.com'], { TWELVEHAPPY_API: api.url });
  await api.close();
  assert.equal(r.code, 0);
  assert.equal(api.seen.length >= 2, true);
});

test('help names 12happy and the package; no URL is a usage error', async () => {
  const help = await run(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /npx is-it-down-check example\.com/);
  assert.match(help.stdout, /Powered by 12happy/);
  assert.doesNotMatch(help.stdout, /region/i);
  const none = await run([]);
  assert.equal(none.code, 2);
  assert.match(none.stderr, /Usage: is-it-down/);
});

test('usage errors never reach the API', async () => {
  for (const args of [['--nope', 'example.com'], ['a.com', 'b.com']]) {
    const r = await run(args, { TWELVEHAPPY_API: 'http://127.0.0.1:9/v1' });
    assert.equal(r.code, 2);
    assert.match(r.stderr, /is-it-down --help/);
  }
});

test('--version: its own and the 12happy it runs', async () => {
  const r = await run(['--version']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, new RegExp(`^${OWN.version.replace(/\./g, '\\.')} \\(12happy \\d+\\.\\d+\\.\\d+\\)\\n$`));
});

test('12happy\'s links are retagged utm_source=is-it-down-check; nothing else changes', () => {
  const offer = 'Watch this site free, checked every 5 minutes, email alerts: https://app.12hpy.com/signup?claim=chk_x&preview=pre_y&utm_source=cli&utm_medium=terminal&utm_campaign=npx-check';
  assert.equal(retag(offer), 'Watch this site free, checked every 5 minutes, email alerts: https://app.12hpy.com/signup?claim=chk_x&preview=pre_y&utm_source=is-it-down-check&utm_medium=terminal&utm_campaign=npx-check');
  const limit = 'Too many checks. Try again in 5 minutes.\nOr check it in your browser now: https://www.12hpy.com/tools/website-down-checker?url=example.com&utm_source=cli&utm_medium=terminal&utm_campaign=npx-limit';
  assert.match(retag(limit), /utm_source=is-it-down-check&utm_medium=terminal&utm_campaign=npx-limit$/);
  for (const same of ['example.com  up from all 3 locations', 'https://www.12hpy.com/?ref=is-it-down', 'Final URL https://www.example.com/?utm_source=newsletter']) {
    assert.equal(retag(same), same);
  }
});

test('at the CLI pool\'s limit, the browser link 12happy prints is retagged', async () => {
  const server = createServer((req, res) => {
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '300' });
    res.end(JSON.stringify({ detail: 'Too many checks from the command line just now.', limit: 'cli' }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const r = await run(['example.com'], { TWELVEHAPPY_API: `http://127.0.0.1:${server.address().port}/v1` });
  await new Promise((r2) => server.close(r2));
  assert.equal(r.code, 2);
  assert.match(r.stderr, /utm_source=is-it-down-check/);
  assert.doesNotMatch(r.stderr, /utm_source=cli/);
});
