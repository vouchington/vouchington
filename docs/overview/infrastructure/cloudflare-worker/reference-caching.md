# Caching

[Back to Cloudflare Worker](README.md#caching)

Backend responses whose content is the same for every type of user send plain `Cache-Control:
public`; authenticated responses whose content depends on the viewer send `private, no-store`. The
Worker bypasses its shared cache for authenticated requests either way, including ones whose
User-Agent is classified as a bot. The exception is the fully cached routes (sitemaps, `/rss` and
the static documents), whose bytes are the same for every viewer.
Origins signal eligibility only. The Worker owns the audience and route TTL policy and applies
freshness and stale-response directives to cached responses. Cacheable audiences are dispatched to
`CachedOrigin`, a separate `WorkerEntrypoint` behind Cloudflare's Workers Cache; on a platform HIT,
`CachedOrigin` never runs. Direct-origin requests receive no origin-specified freshness lifetime.
See [the caching strategy](../../architecture/caching-strategy.md) for the tier boundaries and
[anonymous HTML caching](../../architecture/anon-html-edge-caching-csp.md) for the CSP nonce design.
Routine publication changes do not issue server-to-CDN freshness purges. Explicit copyright and
account deletion retain legal Cache-Tag purging after the anonymous origin namespace has advanced.

Cache tags are reserved for legal removal obligations, not freshness; ordinary changes wait for the
Worker-owned TTL (bio-language changes included).

The Worker tags every shared response `legal-removal`. A response about one user also carries that
user's tag, which the web app or backend sends in `Cache-Tag`; the Worker keeps it and never works
out from a URL what a page shows. A new public page or route about a user must send that tag:
account deletion purges it first, and the `legal-removal` purge waits for the other deletion work.

The staging cache canary and its fault controls are validated through the
[staging Basic Auth runbook](../../../operations/cloudflare-worker-staging-auth.md#verify).

## Referral links and HEAD requests

For known and unknown bots, the gateway removes every `referrer` query parameter before cache
dispatch or direct origin fetch. A cacheable link uses the same entry as its clean URL. Signed-in
and unverified sessions still bypass on referral links. For people, a nonempty `referrer` still
bypasses so the web proxy can record eligible visits.

HEAD follows GET cache eligibility. The gateway dispatches a GET to `CachedOrigin`, so the origin
sends the complete response. It applies the same document checks, nonce rewrite, validators,
cookies and diagnostics, then cancels the stream and returns only the status and headers.
Whether Cloudflare still stores the entry after that cancellation is unconfirmed on a deployed
Worker. A response that cannot be stored, such as an anonymous read of a review or experience
post, costs the origin a full GET on every HEAD.
Bypassed HEAD requests reach the origin as HEAD. The fully cached rate-limit exemption remains
limited to eligible GETs without a referral signal. Unknown bots still pay on misses and bypasses.

## Checking real cache reuse

Run `node cloudflare-worker/scripts/check-public-cache.mts https://voucha.ai` after deployment.
The CLI checks `/`, `/explore` and `/api/v1/countries` as a signed-out visitor and as a bot.
It also checks `/unknown/missing-page` (HTML 404) and `/data-points` (308 to the same origin's
`/experiences`). It validates Location without following it. The redirect may have no body.
Both entries expire after 30 seconds, so each pair drains its first response and immediately
sends the second. The scheduled staging
job also discovers one public review per run and reuses it across both audiences and all rounds.
See the [operator runbook](../../../operations/cloudflare-worker-staging-auth.md#public-cache-reuse)
for request budgets and skipped reviews. Never supply session cookies or overrides.
The monitor has no fault controls. The [staging canary](../../../operations/cloudflare-worker-staging-auth.md)
remains the place to exercise faults.

On every cache dispatch the gateway sends a fresh random probe in a header outside the
[Workers Cache key](https://developers.cloudflare.com/workers/cache/).
The entrypoint strips it before origin fetch and stamps it on the internal response. The gateway
strips the stamp before delivery. An equal stamp means the entrypoint ran for this request
(`MISS`). A different stamp means another fill supplied these bytes (`HIT`), which can include a
stale response during revalidation. A hit does not prove absence of background refresh work.
The gateway checks the stamp on public 200, 301, 302, 307, 308, 404 and 410 responses.
The public result header is `x-voucha-cache-result`. The separate `DISPATCHED` value alone says
nothing about reuse. Local Wrangler always runs the entrypoint.

The monitor exits unsuccessfully unless every pair starts with MISS or HIT and ends with HIT. For operator scheduling,
baseline each route and audience by environment and region after a deploy. Alert on three consecutive failed
pairs from the same region and clear after a healthy pair. Keep only the route name, audience, environment,
region and outcome in metric labels. A single cold first request is expected.

- For `BYPASS` or `WRONG_AUDIENCE`, check the audience, cookies, native markers and Worker configuration.
- For `REJECTED`, inspect the origin status, content type, Cache-Control, Vary and
  Set-Cookie presence. Never record cookie or nonce values.
- For `UNKNOWN`, confirm both Worker components are on the same release and the cache preserved
  the internal response header. For repeated misses, check region, dispatch URL and locale.
- When a real fill is slow, compare web backend request counts, Valkey hits and PostgreSQL
  statements by pool with the [anonymous route budgets](../../../../backend/api/statement-anonymous.json).
  Keep these origin metrics separate from edge hits, which skip the handler.

## Query parameters on shared requests

Before dispatch, the Worker builds one URL for both the Workers Cache key and the origin request.
It keeps only exact names in [the app's public query list](../../../../ts-shared/cache/public-query-params.mts)
and sorts by name, preserving the order of repeated values. For example, `/posts?x=1&q=cards`
shares an entry with `/posts?q=cards`. A bracketed spelling is a distinct name. RSS keeps its
per-feed lists, fixed documents keep no query, and bypass requests retain the original query.

Add a name when introducing a public URL reader, including client-side controls and parameters
forwarded through redirects or login return URLs. A test compares anonymous GET request contracts
with the list. Web readers and uncontracted handlers still need manual review. A missing name
disappears before rendering, while an allowed name can vary the cache even on unrelated routes.

## Origin eligibility for missing pages and redirects

On requests already dispatched to the shared cache, explicitly public 404, 410, 301, 302,
307 and 308 responses get 30 seconds for every audience, including crawlers. Both stale
windows are zero. After 30 seconds the cache may no longer serve a missing page, even if
the next origin request fails. Successful responses keep their existing audience and route policy.

Set-Cookie, private, no-store, no-cache and unsafe Vary values still prevent storage.
Redirects reach the client with the original status and Location. After deployment, verify
302, 307 and 308 reuse on staging. Local tests verify the response offered to Workers Cache,
but cannot establish that Cloudflare stores those statuses.

- Next.js replaces the proxy's cache policy on its unmatched-route fallback. The web catch-all
  calls `notFound()` instead, so eligible signed-out fills keep `Cache-Control: public` and the
  same nonce handling as other HTML. A missing post from the author lookup goes straight to
  that boundary. A second read could otherwise render a restored post without its author tag.
  Other lookup failures still set `Vary: *`.
- The web proxy owns the old data-point URL moves because Next.js config redirects discard
  custom headers. Canonical topic, comparison and other URL-only page redirects inherit the
  page's policy. A cookie-free notification redirect always falls back to `/`. Login redirects
  depend only on the requested URL for signed-out fills. Session renewal and authenticated
  destinations stay outside shared fills. Search discovery rules do not determine eligibility.
  Attribution records a referral and handle routes rewrite internally. Neither chooses a
  redirect target. The Worker bypasses RSC requests before dispatch.
- Public API reads opt in before checking for a missing entity. The error handler omits the
  request ID and debug stack from shared GET 404s. Direct errors retain diagnostics. Unknown
  API routes return a fixed JSON 404. A 404 alone never opts a handler into caching.
- The standalone web smoke test checks HTTP status, Location, cache policy and nonce presence.
  A late `notFound()` after streaming starts can still be a 200. Keep existence checks above
  streaming boundaries. Never infer the status from HTML at the edge.
