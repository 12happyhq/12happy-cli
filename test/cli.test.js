import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const BIN = fileURLToPath(new URL('../bin/12happy.js', import.meta.url));
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const REGIONS_UP = [
  { code: 'ams', label: 'Amsterdam', up: true, status_code: 200, response_time_ms: 182, error: null },
  { code: 'nyc', label: 'New York', up: true, status_code: 200, response_time_ms: 241, error: null },
  { code: 'tlv', label: 'Tel Aviv', up: true, status_code: 200, response_time_ms: 398, error: null },
];

/** A stand-in for the 12happy API: records requests, answers from `routes`. */
async function mockApi(routes) {
  const seen = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, ua: req.headers['user-agent'], body });
      const route = routes(req.method, req.url, seen);
      res.writeHead(route.status, { 'content-type': 'application/json', ...(route.headers ?? {}) });
      res.end(JSON.stringify(route.body ?? {}));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, seen, close: () => new Promise((r) => server.close(r)) };
}

function run(args, env) {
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

const started = { status: 202, body: { id: 'pre_abc', claim_token: 'chk_xyz', status: 'running', url: 'https://example.com/', host: 'example.com' } };

test('a site up everywhere: one line per location, SSL, exit 0, no offer when piped', async () => {
  let polls = 0;
  const api = await mockApi((method, url) => {
    if (method === 'POST' && url === '/v1/checks/preview') return started;
    polls++;
    return polls < 2
      ? { status: 200, body: { id: 'pre_abc', status: 'running', regions: [] } }
      : { status: 200, body: { id: 'pre_abc', status: 'done', url: 'https://example.com/', host: 'example.com', final_url: 'https://www.example.com/', tls: { valid: true, days_left: 71 }, regions: REGIONS_UP } };
  });
  const r = await run(['check', 'example.com'], { TWELVEHAPPY_API: api.url });
  await api.close();

  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^example\.com {2}up from all 3 locations$/m);
  assert.match(r.stdout, /Amsterdam {2}up {4}200 {3}182 ms/);
  assert.match(r.stdout, /Tel Aviv {3}up {4}200 {3}398 ms/);
  assert.match(r.stdout, /SSL valid, 71 days left\. Final URL https:\/\/www\.example\.com\//);
  assert.doesNotMatch(r.stdout, /Watch this site/, 'no offer when stdout is not a terminal');
  assert.doesNotMatch(r.stdout, /\u001b\[/, 'no colour when piped');
  assert.deepEqual(JSON.parse(api.seen[0].body), { url: 'example.com' });
  assert.ok(api.seen[0].ua.startsWith(`12happy-cli/${VERSION} node/`), api.seen[0].ua);
  assert.equal(api.seen[1].url, '/v1/checks/preview/pre_abc');
});

test('down from one location: exit 1 and the error', async () => {
  const regions = [...REGIONS_UP.slice(0, 2), { code: 'tlv', label: 'Tel Aviv', up: false, status_code: 503, response_time_ms: 90, error: 'HTTP 503' }];
  const api = await mockApi((method) =>
    method === 'POST' ? started : { status: 200, body: { id: 'pre_abc', status: 'done', host: 'example.com', regions } },
  );
  const r = await run(['check', 'example.com'], { TWELVEHAPPY_API: api.url });
  await api.close();

  assert.equal(r.code, 1);
  assert.match(r.stdout, /up from 2 of 3 locations/);
  assert.match(r.stdout, /Tel Aviv {3}down {2}503 {4}90 ms {2}HTTP 503/);
});

test('--json for scripts: locations, never "regions", and no offer', async () => {
  const api = await mockApi((method) =>
    method === 'POST' ? started : { status: 200, body: { id: 'pre_abc', status: 'done', url: 'https://example.com/', host: 'example.com', tls: null, regions: REGIONS_UP } },
  );
  const r = await run(['check', 'example.com', '--json'], { TWELVEHAPPY_API: api.url });
  await api.close();

  assert.equal(r.code, 0);
  const out = JSON.parse(r.stdout);
  assert.equal(out.ok, true);
  assert.equal(out.up_locations, 3);
  assert.equal(out.locations[1].label, 'New York');
  assert.equal(out.regions, undefined);
  assert.doesNotMatch(r.stdout, /claim|signup/);
});

test('a rate limit: the wait in minutes, exit 2', async () => {
  const api = await mockApi(() => ({
    status: 429,
    headers: { 'retry-after': '125' },
    body: { title: 'Too many checks', detail: 'We are running a lot of checks from the CLI just now. Try again in 3 minutes.', limit: 'cli' },
  }));
  const r = await run(['check', 'example.com'], { TWELVEHAPPY_API: api.url });
  await api.close();

  assert.equal(r.code, 2);
  const [first, second] = r.stderr.trim().split('\n');
  assert.equal(first, 'We are running a lot of checks from the CLI just now. Try again in 3 minutes.');
  // The CLI's pool is used up: the browser checker has its own.
  assert.match(second, /^Or check it in your browser now: https:\/\/www\.12hpy\.com\/tools\/website-down-checker\?url=example\.com&utm_source=cli&utm_medium=terminal&utm_campaign=npx-limit$/);
});

test("the visitor's own limit: just the wait, no browser link", async () => {
  const api = await mockApi(() => ({
    status: 429,
    headers: { 'retry-after': '300' },
    body: { title: 'Too many checks', detail: 'You have run 10 checks in the last 10 minutes. Try again in 5 minutes.', limit: 'visitor' },
  }));
  const r = await run(['check', 'example.com'], { TWELVEHAPPY_API: api.url });
  await api.close();

  assert.equal(r.code, 2);
  assert.equal(r.stderr.trim(), 'You have run 10 checks in the last 10 minutes. Try again in 5 minutes.');
});

test('localhost is refused by the API: its reason, exit 2', async () => {
  const api = await mockApi(() => ({ status: 422, body: { errors: { url: ['That address is private, so it cannot be checked from the internet.'] } } }));
  const r = await run(['check', 'localhost:3000'], { TWELVEHAPPY_API: api.url });
  await api.close();

  assert.equal(r.code, 2);
  assert.match(r.stderr, /private/);
});

test('no connection to the API: exit 2 with a plain message', async () => {
  const r = await run(['check', 'example.com'], { TWELVEHAPPY_API: 'http://127.0.0.1:9/v1' });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /Could not reach the 12happy API/);
});

test('usage: help, version, unknown command and option, missing URL', async () => {
  assert.equal((await run(['--help'])).code, 0);
  assert.match((await run(['--help'])).stdout, /Usage: 12happy check <url>/);
  assert.equal((await run(['--version'])).stdout.trim(), VERSION);
  for (const args of [[], ['ping', 'x.com'], ['check'], ['check', 'a.com', '--loud'], ['check', 'a.com', 'b.com']]) {
    const r = await run(args);
    assert.equal(r.code, 2, `${args.join(' ')} → ${r.code}`);
  }
});

test('the offer line: only on a terminal, outside CI, and not with --no-offer', async () => {
  const { formatText, offerAllowed } = await import('../src/cli.js');
  const tty = { isTTY: true };
  const opts = { offer: true, json: false };
  assert.equal(offerAllowed(opts, {}, tty), true);
  assert.equal(offerAllowed(opts, { CI: 'true' }, tty), false);
  assert.equal(offerAllowed(opts, {}, { isTTY: false }), false);
  assert.equal(offerAllowed({ ...opts, offer: false }, {}, tty), false);
  assert.equal(offerAllowed({ ...opts, json: true }, {}, tty), false);

  const text = formatText({ id: 'pre_abc', claim_token: 'chk_xyz', host: 'example.com', regions: REGIONS_UP }, { offer: true });
  const line = text.split('\n').at(-1);
  assert.match(line, /^Watch this site free, checked every 5 minutes, email alerts: https:\/\/app\.12hpy\.com\/signup\?/);
  const link = new URL(line.slice(line.indexOf('https://')));
  assert.equal(link.searchParams.get('claim'), 'chk_xyz');
  assert.equal(link.searchParams.get('preview'), 'pre_abc');
  assert.equal(link.searchParams.get('utm_source'), 'cli');
});
