# 12happy

<a href="https://www.producthunt.com/posts/12happy?utm_source=badge-featured&utm_medium=badge&ref=github-readme" target="_blank"><img src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1359880&theme=light" alt="12happy - Featured on Product Hunt" width="250" height="54" /></a>

Is it down, or is it you? Check any URL from several locations at once, from your terminal:

![npx 12happy check https://www.12hpy.com: up from Amsterdam, New York and Tel Aviv, SSL days left](https://raw.githubusercontent.com/12happyhq/12happy-cli/main/docs/check.png)

```
$ npx 12happy check example.com
example.com  up from all 3 locations
  Amsterdam  up    200    41 ms
  New York   up    200    22 ms
  Tel Aviv   up    200   231 ms
SSL valid, 75 days left.
```

No account, no API key, nothing to install beyond Node.js 18 or newer. It runs the same free check as the [website down checker on 12hpy.com](https://www.12hpy.com/tools/website-down-checker): one request from each 12happy location, and what each one got back.

## Usage

```
npx 12happy check <url> [--json] [--no-offer]
npx 12happy scan [folder] [--json] [--no-offer]
```

- `<url>`: a site or an address on it. `example.com` is read as `https://example.com/`. Only public `http` and `https` addresses: private and internal ones (such as `localhost`) are refused, because the checks run from the internet.
- `--json`: the result as JSON, for scripts.
- `--no-offer`: leave out the last line, which offers to watch the site with a free 12happy account. It is only printed on a terminal, never when the output is piped or when `CI` is set.

For each location it prints whether the site answered, the HTTP status and the response time, then the SSL certificate's days left and the final URL after redirects, when they apply.

### Exit codes

| Code | Meaning |
| ---- | ------- |
| 0 | The site is up from every location |
| 1 | It is not up from at least one location: no answer, or an error page such as a 503 |
| 2 | The check could not run: a usage error, a rate limit, or no connection to the 12happy API |

`npx` also exits with 1 when it can't run the CLI at all, for example when the npm registry doesn't answer. In a deploy, read the result instead of the exit code, so that a problem at npm doesn't look like your site being down. As a GitHub Actions step:

```yaml
- name: Check the site is up
  shell: bash
  run: |
    result=$(npx -y 12happy check https://staging.example.com/health --json) || true
    echo "$result"
    case $result in
      *'"ok": true'*) ;;
      *'"ok": false'*) exit 1 ;;
      *) echo "::warning::The check couldn't run, so the site wasn't checked" ;;
    esac
```

The job fails when the site is not up from every location. When the check or npm couldn't run, it warns and carries on. To stop the deploy in that case too, one line is enough:

```
npx -y 12happy check https://staging.example.com/health --no-offer || exit 1
```

### JSON

```
$ npx 12happy check example.com --json
{
  "url": "https://example.com/",
  "host": "example.com",
  "ok": true,
  "up_locations": 3,
  "locations": [
    { "code": "ams", "label": "Amsterdam", "up": true, "status_code": 200, "response_time_ms": 41, "error": null },
    ...
  ],
  "total_locations": 3,
  "tls": { "valid": true, "expires_at": "2027-02-22T23:59:59Z", "days_left": 75 },
  "final_url": null,
  "checked_at": "2026-12-09T20:41:12Z",
  "status": "done"
}
```

## Scan a project

```
$ npx 12happy scan
Public addresses (2)
  https://shop.acme.dev  package.json
  https://api.acme.dev   docker-compose.yml

Services this project uses that 12happy checks (3)
  Stripe  stripe in package.json
    https://www.12hpy.com/status/stripe
  Supabase  @supabase/supabase-js in package.json
    https://www.12hpy.com/status/supabase
  Docker Hub  postgres in docker-compose.yml
    https://www.12hpy.com/status/docker-hub

Open a page to get an email when that service goes down.

Watch shop.acme.dev, api.acme.dev free, with email alerts: create an account at https://app.12hpy.com/signup?... and add the addresses above.
```

`scan` reads the project files of a folder (the current one, or the one you name) and prints the public addresses it found, to watch, and the third-party services the project depends on that 12happy already checks, each with its page on 12hpy.com, where the "email me when it goes down" button is.

- **Offline.** It makes no request of any kind: nothing leaves your machine, and there is no account or key. A test runs it with every network call switched off.
- **What it reads, by exact name:** `package.json`, `composer.json`, `requirements.txt` and `requirements-*.txt`, `pyproject.toml`, `docker-compose.yml`/`.yaml`, `compose.yml`/`.yaml`, `vercel.json` and `netlify.toml`, in the folder and its subfolders to depth 2, skipping `node_modules`, `vendor`, `dist`, `build`, `.git`, virtual environments and similar. At most 2,000 entries and 1 MB per file; symlinks are not followed; a file that does not parse is skipped.
- **What it never reads:** any file whose name starts with `.env`, anything under `.git`, key and certificate files. It does not follow `env_file` entries.
- **Addresses** come from named fields only (`homepage`, `support.url`, `vercel.json` aliases, redirects and rewrites, absolute redirect targets in `netlify.toml`, Traefik `Host` rules, `VIRTUAL_HOST`, `LETSENCRYPT_HOST`) and are printed as scheme and host only: never a path, a query, a port or a `user:password` part. Not listed: localhost, private and `.local`, `.internal` or `.test` addresses, placeholders such as `${HOST}`, `example.com`, code hosts and registries, and the services' own status pages.
- **Services** are listed only when the project says it uses them: a package in a dependency list, an image in a compose file, or `vercel.json`/`netlify.toml` itself. The evidence is printed next to each. Nothing is guessed from a word or a hostname, so a service without such a signal is never listed. The list is the one behind [12hpy.com/status](https://www.12hpy.com/status); it makes no claim about how reliable any service is.
- **The last line** is a plain sign-up link and the addresses to add. It is printed only on a terminal, never when piped or when `CI` is set, and `--no-offer` removes it. The scan never asks anything and never calls anything.
- `--json` prints a fixed shape (`schema`, `scanned`, `files`, `addresses`, `more_addresses`, `services`, `skipped_files`) for scripts. At most 20 addresses are listed; the count of the rest is in `more_addresses`.

Exit code: 0 when the scan ran, even with nothing found; 2 for a usage error, such as a folder that does not exist.

## Use it from an AI coding tool

[`skills/site-check`](skills/site-check/SKILL.md) is a skill in the open [Agent Skills](https://agentskills.io) format. It teaches a coding agent to run `npx 12happy check` after a deploy, or when you ask "is my site up?", and to explain the result. It needs no account and no API key, and it checks one address at a time, never a list or a loop.

Claude Code:

```
claude plugin marketplace add 12happyhq/12happy-cli
claude plugin install 12happy@12happy
```

Gemini CLI:

```
gemini extensions install https://github.com/12happyhq/12happy-cli --ref main
```

Grok Build (formerly Cursor), Codex, Antigravity, GitHub Copilot and others, with the [skills](https://github.com/vercel-labs/skills) installer (Node.js 22.20 or newer):

```
npx skills add 12happyhq/12happy-cli
```

Or copy the `skills/site-check` folder to where your tool reads skills, often `.agents/skills/` in the project.

## Limits

The checks are free and shared, so the API limits how many one address and one site can run, and the CLI has a pool of its own so it never takes the website's. When you reach a limit the CLI says how long to wait and exits with 2. The same URL checked by anyone in the last 90 seconds is answered from that check.

Want a site checked around the clock with alerts? That is what [12happy](https://www.12hpy.com/) does; the [free plan](https://www.12hpy.com/free-uptime-monitoring) needs no card.

## Privacy

`scan` sends nothing. `check` sends one thing: the URL you give it, to the 12happy API (`https://be.12hpy.com`), with a User-Agent naming this tool, its version and your Node.js version (`12happy-cli/0.1.0 node/22.11.0`). Your IP address reaches the API as with any request; the limits use it. There is no account, no key, no telemetry and no config file. See the [privacy policy](https://www.12hpy.com/privacy).

## Development

```
npm test
```

The tests run the CLI against a local stand-in for the API. `npm run vendors:sync -- <path to 12happy-web/src/data/status-services.ts>` rewrites `src/vendors.js` from the web's list of services (Node.js 22.18 or newer); `src/signals.js`, by hand, says which packages prove that a project uses which service, and a test fails if it names a service that is not in the list. `TWELVEHAPPY_API` points the CLI at another API base (default `https://be.12hpy.com/v1`).

## License

MIT
