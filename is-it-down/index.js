/*
 * is-it-down: a thin front for the 12happy CLI.
 *
 * `is-it-down example.com` runs `12happy check example.com`: the same check,
 * the same output and the same exit codes, through 12happy's own code (it is
 * a dependency, nothing is copied). 12happy sends the request, with its own
 * User-Agent, so the free checker's limits are the CLI's. All this file adds
 * is its own help and version, a line saying the check is 12happy's, and
 * utm_source=is-it-down-check on 12happy's links instead of utm_source=cli.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { main } from '12happy/src/cli.js';

const require = createRequire(import.meta.url);
const OWN = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const CHECKER = JSON.parse(readFileSync(require.resolve('12happy/package.json'), 'utf8'));

export const POWERED_BY = 'Powered by 12happy: https://www.12hpy.com/?ref=is-it-down';

const OPTIONS = new Set(['--json', '--no-offer']);

/*
 * 12happy's links (the sign-up offer, and the browser check at a limit) carry
 * utm_source=cli. Retag them so sign-ups from this package can be told apart.
 * Only links that already say utm_source=cli change; if 12happy ever words
 * them differently, they pass through untouched.
 */
export function retag(text) {
  return text.replace(/https:\/\/[^\s]+/g, (url) => {
    let link;
    try {
      link = new URL(url);
    } catch {
      return url;
    }
    if (link.searchParams.get('utm_source') !== 'cli') return url;
    link.searchParams.set('utm_source', 'is-it-down-check');
    return link.toString();
  });
}

/** A stream 12happy can write to (it uses only write and isTTY), with its links retagged. */
function retagged(stream) {
  return { isTTY: stream.isTTY, write: (chunk) => stream.write(retag(String(chunk))) };
}

export const HELP = `Usage: is-it-down <url> [options]

Is it down for everyone or just you? Checks the URL once from 3 locations
(New York, Amsterdam, Tel Aviv): status, response time, SSL days left.

Options:
  --json        Print the result as JSON (for scripts)
  --no-offer    Leave out the line about watching the site with 12happy
  -h, --help    Show this help
  -v, --version Show the version

Exit codes:
  0  The site is up from every location
  1  It isn't up from at least one location: no answer, or an error page such as a 503
  2  The check couldn't run: a usage error, a rate limit, or no connection to the 12happy API

Examples:
  npx ${OWN.name} example.com
  npx ${OWN.name} https://api.example.com/health --json

${POWERED_BY}
`;

export async function run(argv, { stdout = process.stdout, stderr = process.stderr, env = process.env } = {}) {
  if (argv.includes('-h') || argv.includes('--help')) {
    stdout.write(HELP);
    return 0;
  }
  if (argv.includes('-v') || argv.includes('--version')) {
    stdout.write(`${OWN.version} (12happy ${CHECKER.version})\n`);
    return 0;
  }
  const unknown = argv.find((arg) => arg.startsWith('-') && !OPTIONS.has(arg));
  if (unknown) {
    stderr.write(`Unknown option ${unknown}. See is-it-down --help.\n`);
    return 2;
  }
  // `is-it-down check example.com` works too, like `12happy check`.
  const urls = argv.filter((arg) => !arg.startsWith('-'));
  if (urls[0] === 'check') urls.shift();
  if (urls.length === 0) {
    stderr.write(HELP);
    return 2;
  }
  if (urls.length > 1) {
    stderr.write('Check one URL at a time. See is-it-down --help.\n');
    return 2;
  }
  const flags = argv.filter((arg) => OPTIONS.has(arg));
  const code = await main(['check', urls[0], ...flags], { stdout: retagged(stdout), stderr: retagged(stderr), env });
  // On stderr, so `--json` and pipes get exactly what 12happy prints.
  stderr.write(`${POWERED_BY}\n`);
  return code;
}
