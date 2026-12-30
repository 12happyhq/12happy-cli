# is-it-down-check

Is it down for everyone, or just you? Check any website from 3 locations at once (New York, Amsterdam and Tel Aviv), from your terminal:

```
$ npx is-it-down-check example.com
example.com  up from all 3 locations
  Amsterdam  up    200    41 ms
  New York   up    200    22 ms
  Tel Aviv   up    200   231 ms
SSL valid, 75 days left.
Powered by 12happy: https://www.12hpy.com/?ref=is-it-down
```

**Powered by [12happy](https://www.12hpy.com/?ref=is-it-down).** This package is a thin front for the [`12happy`](https://www.npmjs.com/package/12happy) CLI, made by 12happy: `is-it-down-check example.com` runs exactly `12happy check example.com`, through the `12happy` package itself, with the same output and exit codes. It is the same free check as the [website down checker on 12hpy.com](https://www.12hpy.com/tools/website-down-checker?ref=is-it-down).

No account, no API key, nothing to install beyond Node.js 18 or newer.

## Usage

```
npx is-it-down-check <url> [--json] [--no-offer]
```

Installed globally (`npm install -g is-it-down-check`), the command is `is-it-down`:

```
is-it-down example.com
```

- `<url>`: a site or an address on it. `example.com` is read as `https://example.com/`. Only public `http` and `https` addresses: private and internal ones (such as `localhost`) are refused, because the checks run from the internet.
- `--json`: the result as JSON, for scripts. The "Powered by 12happy" line goes to stderr, so the JSON on stdout is untouched.
- `--no-offer`: leave out the line that offers to watch the site with a free 12happy account. It is only printed on a terminal, never when the output is piped or when `CI` is set.

For each location it prints whether the site answered, the HTTP status and the response time, then the SSL certificate's days left and the final URL after redirects, when they apply.

### Exit codes

| Code | Meaning |
| ---- | ------- |
| 0 | The site is up from every location |
| 1 | It is not up from at least one location: no answer, or an error page such as a 503 |
| 2 | The check could not run: a usage error, a rate limit, or no connection to the 12happy API |

## Limits

The same as `npx 12happy check`, because it is that check. The checks are free and shared, so the API limits how many one address and one site can run, and command-line checks have a pool of their own. When you reach a limit it says how long to wait and exits with 2. The same URL checked by anyone in the last 90 seconds is answered from that check.

## Privacy

The only thing sent is the URL you give it, to the 12happy API (`https://be.12hpy.com`), by the `12happy` package, with a User-Agent naming the 12happy CLI, its version and your Node.js version. Your IP address reaches the API as with any request; the limits use it. No account, no key, no telemetry. See the [privacy policy](https://www.12hpy.com/privacy).

## Watch it around the clock

A one-off check tells you about now. To get an email when a site goes down, add it to a free 12happy account: https://www.12hpy.com/?ref=is-it-down

## License

MIT, like the [`12happy`](https://github.com/12happyhq/12happy-cli) CLI.
