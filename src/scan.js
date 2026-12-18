/*
 * npx 12happy scan [folder]
 *
 * Reads the project files of a folder and prints two things: the public addresses it found, to watch, and the
 * third-party services the project depends on that 12happy already checks, each with its page on 12hpy.com (where the
 * "email me when it goes down" button is). Nothing leaves the machine: no request of any kind, no account, no key.
 * The last line, on a person's terminal, is a plain sign-up link and the addresses to add; the scan never asks and never
 * calls anything (Trello #324).
 *
 * What it reads, by exact file name only: package.json, composer.json, requirements.txt and requirements-*.txt,
 * pyproject.toml, docker-compose.yml/.yaml, compose.yml/.yaml, vercel.json and netlify.toml, in the folder and its
 * subfolders to depth 2. It never reads a file whose name starts with .env, anything under .git, key or certificate
 * files, and never follows an env_file or a symlink. At most 2,000 directory entries are looked at and 1 MB of any
 * file; a file that does not parse is skipped.
 *
 * Addresses are printed as scheme and host only (a token, a password or a path never reaches the screen), and only
 * ones that are public: not localhost, private ranges, .local, .internal or .test, not a placeholder such as ${HOST},
 * not example.com, not a code host or registry, and not a service's own status page.
 *
 * A service is listed only when something proves the project uses it (src/signals.js), with that evidence.
 */
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { SIGNALS, matches } from './signals.js';
import { STATUS_PAGE, VENDORS } from './vendors.js';

export const SCHEMA = 1;

const MAX_DEPTH = 2;
const MAX_ENTRIES = 2000;
const MAX_BYTES = 1024 * 1024;
const MAX_ADDRESSES = 20;
const MAX_EVIDENCE = 3;

/** Folders that are somebody else's code or a build's output. */
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'vendor', 'dist', 'build', '.next', '.nuxt', '.output', '.svelte-kit', '.turbo', '.cache',
  '.venv', 'venv', 'env', '__pycache__', 'site-packages', 'target', 'coverage', 'bower_components', '.gradle', '.idea', '.vscode',
]);

const FILES = new Set([
  'package.json', 'composer.json', 'requirements.txt', 'pyproject.toml',
  'docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml', 'vercel.json', 'netlify.toml',
]);
const isRequirements = (name) => /^requirements-[A-Za-z0-9._-]+\.txt$/.test(name);
const isWanted = (name) => !name.startsWith('.env') && (FILES.has(name) || isRequirements(name));

/** Addresses that are not a site of the project's own to watch. */
const OWN_HOSTS = new Set([
  'github.com', 'gitlab.com', 'bitbucket.org', 'npmjs.com', 'www.npmjs.com', 'pypi.org', 'packagist.org', 'hub.docker.com',
]);
const VENDOR_HOSTS = VENDORS.map((v) => hostOf(v.official_url)).filter(Boolean);

const VENDOR_BY_SLUG = new Map(VENDORS.map((v) => [v.slug, v]));

/** A path as shown: forward slashes, relative to the folder, whatever the platform. */
export const toPosix = (p) => p.replace(/\\/g, '/');

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** The files to read: [{ path (relative, posix), full }] and how many were left out. */
export function findFiles(root) {
  const found = [];
  let visited = 0;
  let skipped = 0;
  const queue = [{ dir: root, depth: 0 }];

  while (queue.length && visited < MAX_ENTRIES) {
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      skipped++;
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      if (++visited > MAX_ENTRIES) break;
      // A link is never followed: it can lead out of the folder, and a file behind it is not the project's.
      if (entry.isSymbolicLink()) continue;
      const full = join(dir, entry.name);

      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH && !SKIP_DIRS.has(entry.name) && !entry.name.startsWith('.env')) queue.push({ dir: full, depth: depth + 1 });
      } else if (entry.isFile() && isWanted(entry.name)) {
        found.push({ path: toPosix(relative(root, full)), full });
      }
    }
  }
  return { found, skipped };
}

/** The text of a file, or null if it is too big or cannot be read (counted by the caller). */
function readText(full) {
  try {
    const stat = lstatSync(full);
    if (!stat.isFile() || stat.size > MAX_BYTES) return null;
    return readFileSync(full, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return null;
  }
}

/**
 * The lines of a text file, none longer than LINE_MAX: a line of a million characters is not a dependency list, and
 * every pattern below is run on one line at a time, so none can be made to take longer than a line allows.
 */
const LINE_MAX = 2048;
const linesOf = (text) => text.split(/\r?\n/).map((l) => (l.length > LINE_MAX ? l.slice(0, LINE_MAX) : l));

/** For the terminal: whatever a file says, no control character gets through (an ESC would move the cursor, retitle the window). */
export const printable = (s) => String(s).replace(/[\x00-\x1F\x7F-\x9F]/g, '');

const parseJson = (text) => {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
};

/* ---------------------------------------------------------------- addresses */

const RESERVED = /(^|\.)(localhost|local|internal|test|invalid|example|home\.arpa|lan|corp|intranet)$/;
const EXAMPLE = /(^|\.)example\.(com|org|net)$/;

function privateIp(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (m) {
    const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) // loopback, private, link-local, shared
      || (a === 192 && b === 0 && c <= 2) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113) // reserved and documentation ranges
      || a >= 224;
  }
  return false;
}

/** scheme://host for a public address, else null: no credentials, port, path or query, ever. */
export function publicAddress(raw) {
  if (typeof raw !== 'string') return null;
  const m = /^(https?):\/\/([^/?#\s]+)/i.exec(raw.trim());
  if (!m) return null;
  let host = m[2].slice(m[2].lastIndexOf('@') + 1).replace(/:\d*$/, '').toLowerCase().replace(/\.$/, '');
  // A placeholder or a wildcard is not an address.
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host) || !host.includes('.')) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) ? privateIp(host) : RESERVED.test(host) || EXAMPLE.test(host)) return null;
  if (OWN_HOSTS.has(host)) return null;
  if (VENDOR_HOSTS.some((v) => host === v || host.endsWith(`.${v}`))) return null;
  return `${m[1].toLowerCase()}://${host}`;
}

/** Hosts from a comma or space separated list of VIRTUAL_HOST style values, as https addresses. */
const hostList = (value) => String(value).split(/[,\s]+/).filter(Boolean).map((h) => `https://${h}`);

/* ---------------------------------------------------------------- dependencies */

const pipName = (name) => name.toLowerCase().replace(/[_.]+/g, '-');

function requirementNames(text) {
  const names = [];
  for (const line of linesOf(text)) {
    const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*(?:$|[<>=!~;@#\s])/.exec(line);
    if (m && !line.trim().startsWith('#')) names.push(m[1]);
  }
  return names;
}

/** pyproject.toml: the dependencies of [project], its optional groups, and poetry's tables. Names only. */
function pyprojectNames(text) {
  const names = [];
  let table = '';
  let inArray = false;
  // The first word of each quoted string: "supabase[async]>=2" is supabase.
  const addQuoted = (s) => {
    for (const q of s.match(/"[^"]*"|'[^']*'/g) ?? []) {
      const m = /^[A-Za-z0-9][A-Za-z0-9._-]*/.exec(q.slice(1));
      if (m) names.push(m[0]);
    }
  };

  for (const raw of linesOf(text)) {
    const line = raw.replace(/[ \t]#.*$/, '').trim();
    const header = /^\[{1,2}([^\]]*)\]{1,2}$/.exec(line);
    if (header && !inArray) {
      table = header[1].trim();
      continue;
    }
    const poetry = /^tool\.poetry\.(?:dev-)?dependencies$|^tool\.poetry\.group\.[^.]+\.dependencies$/.test(table);
    // The array ends at a ] outside the quotes: an extra such as "pkg[extra]" does not end it.
    const open = (s) => !s.replace(/"[^"]*"|'[^']*'/g, '').includes(']');
    if (inArray) {
      addQuoted(line);
      inArray = open(line);
    } else if (table === 'project' && /^dependencies\s*=\s*\[/.test(line)) {
      addQuoted(line.slice(line.indexOf('[')));
      inArray = open(line.slice(line.indexOf('[') + 1));
    } else if (table === 'project.optional-dependencies' && /^[A-Za-z0-9_.-]+\s*=\s*\[/.test(line)) {
      addQuoted(line.slice(line.indexOf('[')));
      inArray = open(line.slice(line.indexOf('[') + 1));
    } else if (poetry) {
      const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/.exec(line);
      if (m && m[1].toLowerCase() !== 'python') names.push(m[1]);
    }
  }
  return names;
}

/** image: lines of a compose file, as names without a tag or digest. */
function composeImages(text) {
  const out = [];
  for (const line of linesOf(text)) {
    const m = /^[ \t]*(?:-[ \t]*)?image:[ \t]*["']?([^\s"'#]+)/.exec(line);
    if (!m) continue;
    const name = m[1].replace(/@sha256:.*$/, '').replace(/:[A-Za-z0-9_.-]+$/, '');
    if (name && !name.includes('$')) out.push(name);
  }
  return out;
}

const hasRegistry = (image) => {
  const first = image.split('/')[0];
  return image.includes('/') && (first.includes('.') || first.includes(':') || first === 'localhost');
};

/* ---------------------------------------------------------------- the scan */

/**
 * @returns {{ files: string[], addresses: {url: string, files: string[]}[], more: number, vendors: object[], skipped: number }}
 */
export function scan(folder) {
  const root = resolve(folder);
  const { found, skipped: unreadable } = findFiles(root);
  const addresses = new Map();
  const evidence = new Map(); // slug => [{ file, entry }]
  const read = [];
  let skipped = unreadable;

  const note = (slug, file, entry) => {
    const list = evidence.get(slug) ?? [];
    if (!list.some((e) => e.file === file && e.entry === entry)) list.push({ file, entry });
    evidence.set(slug, list);
  };
  const address = (raw, file) => {
    const url = publicAddress(raw);
    if (!url) return;
    const host = url.slice(url.indexOf('://') + 3);
    const have = addresses.get(host);
    if (have) {
      if (!have.files.includes(file)) have.files.push(file);
      if (url.startsWith('https')) have.url = url;
    } else {
      addresses.set(host, { url, files: [file] });
    }
  };
  const byEcosystem = (ecosystem, names, file, norm = (n) => n) => {
    for (const name of names) {
      for (const [slug, signal] of Object.entries(SIGNALS)) {
        if ((signal[ecosystem] ?? []).some((p) => matches(p, norm(name)))) note(slug, file, name);
      }
    }
  };

  for (const { path, full } of found) {
    const text = readText(full);
    if (text === null) {
      skipped++;
      continue;
    }
    const name = path.split('/').pop();
    // A JSON file that is not an object is skipped, and is no signal either.
    const json = ['package.json', 'composer.json', 'vercel.json'].includes(name) ? parseJson(text) : undefined;
    if (json === null) {
      skipped++;
      continue;
    }
    read.push(path);

    // A file that is there is itself a signal (vercel.json, netlify.toml, package.json).
    for (const [slug, signal] of Object.entries(SIGNALS)) {
      if ((signal.file ?? []).includes(name)) note(slug, path, name);
    }

    if (name === 'package.json') {
      byEcosystem('npm', ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) => Object.keys(json[k] ?? {})), path);
      address(json.homepage, path);
    } else if (name === 'composer.json') {
      byEcosystem('composer', [...Object.keys(json.require ?? {}), ...Object.keys(json['require-dev'] ?? {})], path, (n) => n.toLowerCase());
      address(json.homepage, path);
      address(json.support?.url, path);
    } else if (isRequirements(name) || name === 'requirements.txt') {
      byEcosystem('pip', requirementNames(text), path, pipName);
    } else if (name === 'pyproject.toml') {
      byEcosystem('pip', pyprojectNames(text), path, pipName);
    } else if (name === 'vercel.json') {
      for (const a of [json.alias].flat()) address(typeof a === 'string' && !a.includes('://') ? `https://${a}` : a, path);
      for (const r of [...(json.redirects ?? []), ...(json.rewrites ?? [])]) address(r?.destination, path);
    } else if (name === 'netlify.toml') {
      for (const line of linesOf(text)) {
        const m = /^[ \t]*to[ \t]*=[ \t]*["'](https?:\/\/[^"']+)["']/.exec(line);
        if (m) address(m[1], path);
      }
    } else {
      // docker-compose.yml, compose.yaml and the like.
      const images = composeImages(text);
      byEcosystem('image', images, path);
      // Pulled from Docker Hub: an image with no registry address of its own.
      for (const image of images) if (!hasRegistry(image)) note('docker-hub', path, image);
      for (const line of linesOf(text)) {
        for (const m of line.matchAll(/Host\(([^)]*)\)/g)) {
          for (const h of m[1].matchAll(/`([^`]+)`/g)) address(`https://${h[1]}`, path);
        }
        for (const m of line.matchAll(/\b(?:VIRTUAL_HOST|LETSENCRYPT_HOST)\b["']?\s*[=:]\s*["']?([^\s"'#]+)/g)) {
          for (const h of hostList(m[1])) address(h, path);
        }
      }
    }
  }

  const all = [...addresses.values()];
  const vendors = VENDORS.filter((v) => evidence.has(v.slug)).map((v) => ({
    slug: v.slug,
    name: v.name,
    category: v.category,
    page: `${STATUS_PAGE}${v.slug}`,
    official_url: v.official_url,
    evidence: evidence.get(v.slug).slice(0, MAX_EVIDENCE),
  }));

  return { files: read, addresses: all.slice(0, MAX_ADDRESSES), more: Math.max(0, all.length - MAX_ADDRESSES), vendors, skipped };
}

/* ---------------------------------------------------------------- the output */

function paint(enabled) {
  const wrap = (code) => (s) => (enabled ? `\u001b[${code}m${s}\u001b[0m` : s);
  return { dim: wrap(2), bold: wrap(1) };
}

/** The sign-up link of the last line: plain, no token, tagged as coming from the scan. */
export function signupLink(base) {
  const link = new URL(base);
  link.searchParams.set('utm_source', 'cli');
  link.searchParams.set('utm_medium', 'terminal');
  link.searchParams.set('utm_campaign', 'npx-scan');
  return link.toString();
}

export function formatText(result, { color = false, offer = false, signup = 'https://app.12hpy.com/signup' } = {}) {
  const c = paint(color);
  const lines = [];

  if (!result.addresses.length && !result.vendors.length) {
    lines.push(result.files.length
      ? `Read ${result.files.length} project file${result.files.length === 1 ? '' : 's'}: no public address and no service we check.`
      : 'No project files found here (package.json, composer.json, requirements.txt, pyproject.toml, a compose file, vercel.json or netlify.toml).');
  }

  if (result.addresses.length) {
    lines.push(c.bold(`Public addresses (${result.addresses.length + result.more})`));
    const width = Math.max(...result.addresses.map((a) => a.url.length));
    for (const a of result.addresses) lines.push(`  ${a.url.padEnd(width)}  ${c.dim(printable(a.files[0]))}`);
    if (result.more) lines.push(c.dim(`  and ${result.more} more`));
  }

  if (result.vendors.length) {
    if (lines.length) lines.push('');
    lines.push(c.bold(`Services this project uses that 12happy checks (${result.vendors.length})`));
    for (const v of result.vendors) {
      lines.push(`  ${printable(v.name)}  ${c.dim(v.evidence.map((e) => (e.entry === e.file.split('/').pop() ? printable(e.file) : `${printable(e.entry)} in ${printable(e.file)}`)).join(', '))}`);
      lines.push(`    ${printable(v.page)}`);
    }
    lines.push('', 'Open a page to get an email when that service goes down.');
  }

  if (result.skipped) lines.push(c.dim(`${result.skipped} file${result.skipped === 1 ? '' : 's'} skipped (too big, or not readable).`));

  if (offer && result.addresses.length) {
    lines.push('', `Watch ${result.addresses.map((a) => a.url.slice(a.url.indexOf('://') + 3)).join(', ')} free, with email alerts: create an account at ${signupLink(signup)} and add the addresses above.`);
  } else if (offer) {
    lines.push('', `Watch your own site free, with email alerts: ${signupLink(signup)}`);
  }
  return lines.join('\n');
}

/** The fixed shape for scripts. `schema` changes only when a field is removed or changes its meaning. */
export function formatJson(result, { scanned = '.' } = {}) {
  const text = JSON.stringify(
    {
      schema: SCHEMA,
      scanned: toPosix(scanned),
      files: result.files,
      addresses: result.addresses.map((a) => ({ url: a.url, files: a.files })),
      more_addresses: result.more,
      services: result.vendors.map((v) => ({
        slug: v.slug, name: v.name, category: v.category, page: v.page, official_url: v.official_url, evidence: v.evidence,
      })),
      skipped_files: result.skipped,
    },
    null,
    2,
  );
  // JSON.stringify escapes up to U+001F; DEL and the C1 controls (U+009B is a terminal's own CSI) it leaves as they are.
  return text.replace(/[\x7F-\x9F]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`);
}
