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
```

- `<url>`: a site or an address on it. `example.com` is read as `https://example.com/`. Only public `http` and `https` addresses: private and internal ones (such as `localhost`) are refused, because the checks run from the internet.
- `--json`: the result as JSON, for scripts.
- `--no-offer`: leave out the last line, which offers to watch the site with a free 12happy account. It is only printed on a terminal, never when the output is piped or when `CI` is set.

For each location it prints whether the site answered, the HTTP status and the response time, then the SSL certificate's days left and the final URL after redirects, when they apply.

### Exit codes

| Code | Meaning |
| ---- | ------- |
| 0 | Every location got an answer |
| 1 | At least one location did not |
| 2 | Usage error, a rate limit, or no connection to the 12happy API |

So it works as a smoke test after a deploy:

```
npx 12happy check https://staging.example.com/health --no-offer || exit 1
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

## Limits

The checks are free and shared, so the API limits how many one address and one site can run, and the CLI has a pool of its own so it never takes the website's. When you reach a limit the CLI says how long to wait and exits with 2. The same URL checked by anyone in the last 90 seconds is answered from that check.

Want a site checked around the clock with alerts? That is what [12happy](https://www.12hpy.com/) does; the free plan needs no card.

## Privacy

The CLI sends one thing: the URL you give it, to the 12happy API (`https://be.12hpy.com`), with a User-Agent naming this tool, its version and your Node.js version (`12happy-cli/0.1.0 node/22.11.0`). Your IP address reaches the API as with any request; the limits use it. There is no account, no key, no telemetry and no config file. See the [privacy policy](https://www.12hpy.com/privacy).

## Development

```
npm test
```

The tests run the CLI against a local stand-in for the API. `TWELVEHAPPY_API` points the CLI at another API base (default `https://be.12hpy.com/v1`).

## License

MIT
