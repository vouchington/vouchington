# Web Integration Tests

Source entrypoint: [integration-tests/web/README.md](../../../../../integration-tests/web/README.md). Read [AGENTS.md](../../../../../integration-tests/web/AGENTS.md) before changing suite setup, artifacts, data ownership, tracing, or failure behavior.

Fetch-based tests of the built application along `client -> Cloudflare Worker -> Next.js -> backend`. Use this suite, not Playwright, for status codes, redirects, route existence, headers and cache behavior, `robots.txt`/`llms.txt`, metadata, canonical links, JSON-LD, static copy, and link attributes.

- **Reserved ports.** Global setup reserves the backend, image lambda, Next.js, worker, and inspector ports outside the kernel ephemeral range. A port from `listen(0)` can be handed to a localhost connection as a source port during a child's startup, which then fails to bind with `EADDRINUSE`.
- **API helper coverage.** Every new helper in `web/lib/api/client/` or `server/` needs a case in the `web-api` route tests. Infrastructure helpers (`psql`, `valkey`) and Stripe- or S3-dependent ones are exempt.
