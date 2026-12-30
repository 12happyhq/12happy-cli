/*
 * npx 12happy check <url>
 * npx 12happy scan [folder]   (src/scan.js: offline, no request of any kind)
 *
 * Runs 12happy's free, no-account check of a URL from every location at once
 * (the same check as https://www.12hpy.com/tools/website-down-checker) and
 * prints what each location got. No account, no key, no telemetry: the only
 * thing sent is the URL, to the 12happy API, with a User-Agent that names this
 * tool and its version.
 *
 * Exit codes of check: 0 the site is up from every location, 1 it is not up from at
 * least one (no answer, or an error page such as a 503), 2 a usage error, a limit, or
 * the API could not be reached. Of scan: 0 when it ran, even with nothing found, 2 for
 * a usage error.
 */
import { readFileSync, statSync } from 'node:fs';
import { formatJson as scanJson, formatText as scanText, printable, scan } from './scan.js';

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const API = (process.env.TWELVEHAPPY_API || 'https://be.12hpy.com/v1').replace(/\/$/, '');
const SIGNUP = process.env.TWELVEHAPPY_SIGNUP_URL || 'https://app.12hpy.com/signup';
/* The same check in the browser: the website's checker has a pool of its own, so it still runs when the CLI's is used up. */
const BROWSER_CHECK = process.env.TWELVEHAPPY_BROWSER_CHECK_URL || 'https://www.12hpy.com/tools/website-down-checker';
const USER_AGENT = `12happy-cli/${VERSION} node/${process.versions.node}`;

/** How long to wait for every location; the API itself gives up on a slow one after about 12 seconds. */
const WAIT_MS = Number(process.env.TWELVEHAPPY_WAIT_MS) || 20_000;
const POLL_MS = Number(process.env.TWELVEHAPPY_POLL_MS) || 1_000;

const HELP = `Usage: 12happy check <url> [options]
       12happy scan [folder] [options]

check  Checks a URL from every 12happy location at once and prints what each got.
scan   Reads the project files in a folder (default: here), to depth 2, and lists the public
       addresses it found and the services the project uses that 12happy checks, each with
       its page on 12hpy.com. It makes no request of any kind, and never reads a .env file.

Options:
  --json        Print the result as JSON (for scripts)
  --no-offer    Leave out the line about watching the site with 12happy
  -h, --help    Show this help
  -v, --version Show the version

Exit codes of check:
  0  The site is up from every location
  1  It isn't up from at least one location: no answer, or an error page such as a 503
  2  The check couldn't run: a usage error, a rate limit, or no connection to the 12happy API

Exit codes of scan: 0 when it ran, even with nothing found; 2 for a usage error.

Examples:
  npx 12happy check example.com
  npx 12happy check https://api.example.com/health --json
  npx 12happy scan
  npx 12happy scan ./my-project --json
`;

export class CliError extends Error {
  constructor(message, code = 2) {
    super(message);
    this.code = code;
  }
}

/** @returns {{ command: string|null, url: string|null, json: boolean, offer: boolean, help: boolean, version: boolean }} */
export function parseArgs(argv) {
  const out = { command: null, url: null, json: false, offer: true, help: false, version: false };
  const rest = [];
  for (const arg of argv) {
    if (arg === '--json') out.json = true;
    else if (arg === '--no-offer') out.offer = false;
    else if (arg === '-h' || arg === '--help') out.help = true;
    else if (arg === '-v' || arg === '--version') out.version = true;
    else if (arg.startsWith('-')) throw new CliError(`Unknown option ${arg}. See 12happy --help.`);
    else rest.push(arg);
  }
  out.command = rest[0] ?? null;
  out.url = rest[1] ?? null;
  if (rest.length > 2) throw new CliError(out.command === 'scan' ? 'Scan one folder at a time. See 12happy --help.' : 'Check one URL at a time. See 12happy --help.');
  return out;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(method, path, body) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        'user-agent': USER_AGENT,
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    throw new CliError(`Could not reach the 12happy API (${error?.cause?.code ?? error?.message ?? 'network error'}). Check your connection and try again.`);
  }
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON: a proxy's error page. Handled below by the status.
  }
  return { res, json };
}

/** The website's checker with the address filled in, tagged as coming from the CLI. */
export function browserCheckUrl(url) {
  const link = new URL(BROWSER_CHECK);
  link.searchParams.set('url', url);
  link.searchParams.set('utm_source', 'cli');
  link.searchParams.set('utm_medium', 'terminal');
  link.searchParams.set('utm_campaign', 'npx-limit');
  return link.toString();
}

/** Starts the check and waits for every location (or the API's own deadline). */
export async function runCheck(url) {
  const start = await request('POST', '/checks/preview', { url });
  if (start.res.status === 422) {
    const detail = start.json?.errors?.url?.[0] ?? start.json?.detail ?? 'That URL cannot be checked.';
    // Private and internal addresses (localhost too) are refused by design: the checks run from the internet.
    throw new CliError(detail);
  }
  if (start.res.status === 429) {
    const wait = Number(start.res.headers.get('retry-after')) || 60;
    const minutes = Math.max(1, Math.ceil(wait / 60));
    let message = `${start.json?.detail ?? 'Too many checks just now.'}`.replace(/\s*Try again in.*$/, '') + ` Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
    // Only when the CLI's shared pool is used up, not the visitor's own 10 in 10 minutes.
    if (start.json?.limit === 'cli') message += `\nOr check it in your browser now: ${browserCheckUrl(url)}`;
    throw new CliError(message);
  }
  if (start.res.status !== 202 || !start.json?.id) {
    throw new CliError(`The 12happy API answered ${start.res.status}. Try again in a minute.`);
  }

  const { id, claim_token: claimToken } = start.json;
  const deadline = Date.now() + WAIT_MS;
  let result = null;
  while (Date.now() < deadline) {
    const poll = await request('GET', `/checks/preview/${encodeURIComponent(id)}`);
    if (poll.res.ok && poll.json) {
      result = poll.json;
      if (result.status === 'done' || result.status === 'partial') break;
    } else if (poll.res.status === 429) {
      const wait = Number(poll.res.headers.get('retry-after')) || 5;
      await sleep(Math.min(wait * 1000, Math.max(0, deadline - Date.now())));
      continue;
    }
    await sleep(POLL_MS);
  }
  if (!result) throw new CliError('The check did not finish in time. Try again in a minute.');
  return { ...result, claim_token: claimToken };
}

/** The sign-up link that turns this check into the first monitor of a free account (valid 24 hours). */
export function watchUrl(result) {
  const link = new URL(SIGNUP);
  link.searchParams.set('claim', result.claim_token);
  link.searchParams.set('preview', result.id);
  link.searchParams.set('utm_source', 'cli');
  link.searchParams.set('utm_medium', 'terminal');
  link.searchParams.set('utm_campaign', 'npx-check');
  return link.toString();
}

const answered = (region) => region.up === true;

export function summary(result) {
  const regions = result.regions ?? [];
  const up = regions.filter(answered).length;
  return { up, total: regions.length, ok: regions.length > 0 && up === regions.length };
}

function paint(enabled) {
  const wrap = (code) => (s) => (enabled ? `\u001b[${code}m${s}\u001b[0m` : s);
  return { green: wrap(32), red: wrap(31), dim: wrap(2), bold: wrap(1) };
}

export function formatText(result, { color = false, offer = false } = {}) {
  const c = paint(color);
  const { up, total, ok } = summary(result);
  const lines = [];
  const state = ok ? c.green(`up from all ${total} locations`) : up === 0 ? c.red(`down from all ${total} locations`) : c.red(`up from ${up} of ${total} locations`);
  lines.push(`${c.bold(result.host ?? result.url)}  ${state}`);

  const regions = result.regions ?? [];
  const width = Math.max(0, ...regions.map((r) => String(r.label ?? r.code).length));
  for (const r of regions) {
    const label = String(r.label ?? r.code).padEnd(width);
    const status = r.status_code == null ? '---' : String(r.status_code);
    const time = r.response_time_ms == null ? '' : `${r.response_time_ms} ms`.padStart(8);
    const mark = answered(r) ? c.green('up  ') : c.red('down');
    const why = !answered(r) && r.error ? `  ${c.dim(r.error)}` : '';
    lines.push(`  ${label}  ${mark}  ${status.padEnd(3)} ${time}${why}`);
  }

  const facts = [];
  if (result.tls) {
    facts.push(result.tls.valid
      ? `SSL valid, ${result.tls.days_left} day${result.tls.days_left === 1 ? '' : 's'} left.`
      : c.red(`SSL not valid${result.tls.days_left < 0 ? `: expired ${-result.tls.days_left} days ago` : ''}.`));
  }
  if (result.final_url && result.final_url !== result.url) facts.push(`Final URL ${result.final_url}`);
  if (facts.length) lines.push(facts.join(' '));
  if (result.reused && result.age_seconds != null) lines.push(c.dim(`Checked ${result.age_seconds} s ago by someone else; results are shared for 90 seconds.`));

  if (offer && result.claim_token) {
    lines.push(`Watch this site free, checked every 5 minutes, email alerts: ${watchUrl(result)}`);
  }
  return lines.join('\n');
}

export function formatJson(result) {
  const { up, total, ok } = summary(result);
  return JSON.stringify(
    {
      url: result.url,
      host: result.host,
      ok,
      up_locations: up,
      locations: (result.regions ?? []).map((r) => ({
        code: r.code,
        label: r.label,
        up: r.up === true,
        status_code: r.status_code ?? null,
        response_time_ms: r.response_time_ms ?? null,
        error: r.error ?? null,
      })),
      total_locations: total,
      tls: result.tls ?? null,
      final_url: result.final_url ?? null,
      checked_at: result.checked_at ?? null,
      status: result.status,
    },
    null,
    2,
  );
}

/** The offer line only on a person's terminal: never piped, never in CI. */
export function offerAllowed(opts, env = process.env, stdout = process.stdout) {
  return opts.offer && !opts.json && Boolean(stdout.isTTY) && !env.CI;
}

/** scan: the project files of a folder, read here and nowhere else. No request is made. */
function runScan(opts, { stdout, stderr, env }) {
  const folder = opts.url ?? '.';
  try {
    if (!statSync(folder).isDirectory()) throw new Error('not a folder');
  } catch {
    stderr.write(`Cannot read "${printable(folder)}" as a folder. Try: 12happy scan\n`);
    return 2;
  }
  const result = scan(folder);
  const color = Boolean(stdout.isTTY) && !env.NO_COLOR && !opts.json;
  stdout.write(`${opts.json ? scanJson(result, { scanned: folder }) : scanText(result, { color, offer: offerAllowed(opts, env, stdout), signup: SIGNUP })}\n`);
  return 0;
}

export async function main(argv, { stdout = process.stdout, stderr = process.stderr, env = process.env } = {}) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    stderr.write(`${error.message}\n`);
    return 2;
  }
  if (opts.version) {
    stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (opts.help || !opts.command) {
    (opts.help ? stdout : stderr).write(HELP);
    return opts.help ? 0 : 2;
  }
  if (opts.command === 'scan') return runScan(opts, { stdout, stderr, env });
  if (opts.command !== 'check') {
    stderr.write(`Unknown command "${opts.command}". Try: 12happy check example.com or 12happy scan\n`);
    return 2;
  }
  if (!opts.url) {
    stderr.write('Which URL? Try: 12happy check example.com\n');
    return 2;
  }

  try {
    const result = await runCheck(opts.url);
    const color = Boolean(stdout.isTTY) && !env.NO_COLOR && !opts.json;
    stdout.write(`${opts.json ? formatJson(result) : formatText(result, { color, offer: offerAllowed(opts, env, stdout) })}\n`);
    return summary(result).ok ? 0 : 1;
  } catch (error) {
    if (error instanceof CliError) {
      stderr.write(`${error.message}\n`);
      return error.code;
    }
    throw error;
  }
}
