# Caching Strategy reference

[Back to Caching Strategy](caching-strategy.md)

## Client-Side Personalization

All user preferences are stored in `localStorage` -- no cookies, no server-side reads, no database persistence. This ensures cached pages are identical for all anonymous users.

The Cloudflare Worker owns HTTP cache lifetimes. Origins signal cacheability with plain `public`
when the content is the same for every type of user, signed in or not, and with `private, no-store`
for authenticated responses whose content depends on the viewer; they do not choose a freshness
duration. A Valkey cache key can be shared with signed-in users on the same test when writes
invalidate the entry; list and search caches that only expire by TTL stay logged-out only. The
Worker applies its status, audience and route policy before returning a cacheable response to the client.
Direct origin requests, including local development paths that bypass the Worker, receive the origin
signal without an explicit freshness lifetime. A direct client must revalidate or apply its own HTTP
caching policy rather than assume the edge lifetime.

## Cache Invalidation

- **Entity cache**: Invalidated on mutations via job queue (`invalidate.*` from `@services/entity-cache`). Lookup caches and entity caches are invalidated separately when identifiers change (username, slug, aliases, URL).
- **Search cache**: Natural expiry under its own Valkey TTL, independent of HTTP caching. No explicit invalidation.
- **Anonymous origin snapshots and search caches**: RSS post snapshots bind eligibility and content
  in one read. Feed, community, hostname, hostname URL and web searches cache result IDs and order.
  The origin loads current rows by ID when serving the page. Membership and ranking can lag until
  expiry even when an edit is already visible.
- **CF Worker edge cache**: Freshness comes from the Worker's status, audience and route policy.
  Anonymous readers may observe a cached response until it expires, including after a public post
  changes visibility. Requests must not query the origin merely to re-check whether cached posts
  are still public. Server-to-CDN `Cache-Tag` purging is reserved for legal removal obligations,
  including copyright removal and user deletion; it is not a freshness mechanism. The authenticated
  purge path remains separate from ordinary expiry and must fail visibly if a required legal purge
  cannot complete.
  All regular cached responses carry one shared legal-removal tag so legal erasure can evict
  embedded content in threads, lists, HTML, and feeds without collecting dependency identities
  before streaming. The staging canary keeps its separate override tag.
  Account deletion attempts an immediate purge after the privacy fence commits, but keeps the
  coarse purge owed until erasure and sibling external work finish. Its final durable purge must
  complete before deletion is acknowledged. A copyright action instead completes with its purge
  recorded as owed, and the reconciler's `purges` stage retries it until it succeeds.
  Before that edge purge, legal removal advances the anonymous origin cache namespace, so
  old in-flight origin fills cannot repopulate the edge from the current namespace.
  A deployed copyright purge also stays owed if legal purging is disabled or its target is missing;
  local and undeployed environments retain their explicit no-cache opt-out. This intentionally
  evicts broadly after legal removal, with an unmeasured cache-warmup cost.

## What is NOT Cached

Eligible anonymous SSR HTML is cached — see
[Anonymous HTML edge caching vs. CSP nonces](./anon-html-edge-caching-csp.md) for why that's safe
despite the per-request CSP nonce. What's still excluded from the edge cache:

- **Authenticated responses**: CF Worker bypasses its cache for authenticated users, except on fully
  cached static routes. The Worker checks the session before applying the bot tier.
- **RSC fetches** bypass shared caching even when signed out. See the
  [Flight navigation trace](#flight-navigation-trace) for the router state and nonce constraints.
- **Login page**: `/login` and `/login/` bypass the edge cache so Cloudflare Turnstile renders on
  every page load
- **`/auth/callback*`**: OAuth popup-relay pages bypass the edge cache — a stale cached page mid-flow
  would replay a previous provider's callback params to the client-side relay script
- **Admin routes**: bypass unconditionally regardless of auth state, to prevent cross-user leakage
  if JWT verification is temporarily unavailable
- **Responses with `Set-Cookie`**: Origin cookies exclude a response from the shared edge cache.
  Gateway-minted session cookies are appended after the shared lookup, and their final response is
  no-store for browsers and downstream intermediaries. Cookie delivery does not bypass anonymous
  edge caching or change its lifetime.
- **All 5xx and all 4xx except 404 and 410** stay out of the edge cache. On eligible shared
  requests, 404, 410, 301, 302, 307 and 308 require explicit `Cache-Control: public` and the
  usual storage checks. Visitors and crawlers share the same
  [short edge lifetime](../infrastructure/cloudflare-worker/reference-caching.md#origin-eligibility-for-missing-pages-and-redirects).
  A restored page can still appear missing until expiry. The Worker allows no stale reuse
  during revalidation or on error. Actual edge reuse of 302, 307 and 308 remains unconfirmed.
- **Write operations**: POST, PATCH, PUT, DELETE requests
- **Private/personalized endpoints**: the route families in
  `cloudflare-worker/src/cache-route-policy.mts`, and any endpoint requiring authentication. A new
  personalized endpoint is added there. The Worker policy
  bypasses `CachedOrigin` for those backend route families and forces no-store
  headers on the client response as a defense in depth if an origin route accidentally emits a
  public header. When a bot-classified request hits one of these private bypasses, the Worker
  keeps the bot session invariant and strips `st`/`dt` before forwarding to the backend.
- **Session renewal, OAuth consent and feature overrides** bypass shared lookup.

### Referral attribution

For people, a nonempty `referrer` query value bypasses shared lookup. Share links carry this marker so eligible
clicks reach the [web proxy](../../../web/proxy.ts) with session and device cookies.
The landing page owner takes precedence over the marker value. Both bot tiers share the clean URL's
cache entry and the Worker strips `referrer` before origin fetch. Bots and Global Privacy
Control requests receive no referral credit. [Plain anonymous handle visits](https://github.com/vouchington/vouchington/pull/5699)
to `/@handle` and `/@handle/:slug`, including an empty `?referrer=`, intentionally remain
eligible for caching. A hit skips origin attribution.

### Flight navigation trace

Next.js returns a React Server Component (Flight) patch for a client navigation. The patch
depends on which layouts are mounted. The [integration test](../../../integration-tests/web/tests/__tests__/flight-navigation.test.mts)
sends router trees for `/` and `/explore` to `/plans` through the Worker and a production Next.js
build. For each tree and request mode, it follows Next's redirect to the correct `_rsc` URL,
then replays that URL in English and Spanish. The table counts final responses from one serial run.

| Signed-out request | Responses | Distinct `_rsc` values | Backend requests observed                                                                |
| ------------------ | --------: | ---------------------: | ---------------------------------------------------------------------------------------- |
| Navigation         |         6 |                      2 | One `/api/v1/memberships/plans` per response, plus two localization reads across the run |
| Prefetch           |         6 |                      2 | None. Next still returned a route patch for each request                                 |

All twelve responses were `BYPASS` and `no-store`. Localization reads depend on which catalogs
are warm. The trace counts API requests from Next, so it cannot establish Valkey misses, database
reads or the production hit rate. The four sample URLs collapse to one path per locale under
[`getCacheDispatchUrl`](../../../cloudflare-worker/src/cache-dispatch-url.mts), which strips
`_rsc`. The [dispatch request](../../../cloudflare-worker/src/cache-dispatch.mts) omits the
router tree and prefetch header. Preserving the hash alone also fails to identify the audience.
The same URL returned “Plans” or “Planes” depending on language. With signed-in cookies it
also fetched `/api/v1/memberships/me`, which disappeared again when the cookies were cleared.

Each navigation embedded its own CSP nonce. Neither mode leaked the cache placeholder. The
fetch test cannot verify scripts inserted into a previously loaded document under that
document's [CSP](./anon-html-edge-caching-csp.md). Keep both modes on bypass until a bounded
key and request reconstruction preserve the patch, locale and session isolation, and browser
navigation verifies nonce handling. The sample establishes no safe cross-request reuse.

To reproduce, follow the [web integration setup](../../development/testing/integration-tests/web/README.md)
and run the focused suite in the initialized worktree.

```bash
bun --no-env-file test-helpers/bun-test/run.mts web-integration integration-tests/web/tests/__tests__/flight-navigation.test.mts
```

### Signed-out reviews, experience series and native GETs

The [Worker dispatch decision](../../../cloudflare-worker/src/cache-dispatch-decision.mts)
controls whether a request can look up shared bytes. A miss still needs a cacheable origin
response. Conversely, an origin can return `public` on a request that bypassed the edge.

- **Review detail, experience detail and mixed list HTML** (200 responses) are cached for signed-out visitors
  and crawlers. A linked experience made private can remain visible on a cached review page
  at `/review/:slug`. The same applies to series previews in HTML and embedded page data.
  Visitor copies expire after 30 seconds with no stale serving. Crawler copies stay fresh
  for one day and can then be served stale for up to two days during revalidation or one
  day on error.
- **Review Markdown** at `/review/:slug.md` and `/reviews.md` follows normal anonymous cache
  policy. The [Markdown renderer](../../../backend/md/posts.mts) uses the indexable public
  projection without the linked-experience panel.
- **Post detail** at `/api/v1/posts/:idOrSlug` stays `private, no-store` for reviews and
  experiences, even with empty links or neighbors. Other anonymous post types can return
  `public`. A linked post can become private, be unpublished or be deleted. Experience
  neighbors can change in both directions. Author editing fields and private subjects depend
  on the viewer.
- **Post search** at `/api/v1/posts` can be public for anonymous empty results and lists
  without previews. Any nonempty series preview, including on a returned root, keeps the
  whole response private because it contains other posts' IDs, titles and slugs.
- **Community posts** at `/api/v1/communities/:idOrSlug/posts` apply the same preview check
  across pinned and regular results. Only a public community with no viewer qualifies for
  sharing. Another member of the series can belong to a private community.
- **Native backend GETs** declaring `x-voucha-client: swift` or `dotnet` bypass shared lookup
  even without a login. This alone does not force no-store. The origin validates client
  metadata and can select a different representation. For example, authenticated
  `/api/v1/reports`, `/api/v1/reports/:id` and `/api/v1/communities/:idOrSlug/reports/pending`
  map the proof reason to other for native clients. Keep those routes private.

#### What could be shared

- **Native search.** A standalone experience search returned equal JSON for web, Swift and
  .NET in the [API fixture](../../../backend/api/v1/posts/__tests__/posts.native-experience-wire.test.mts).
  Limit an initial candidate to this public, preview-free projection. A hit skips origin
  validation and a trusted cache fill is exempt from it. First preserve [client and device
  handling](request-client-info.md), rate limits and attribution on every request. Test each
  client warming the others' entries, including errors, cookies, locale and app versions.
  Treat client headers as declarations, never as credentials.

## Related

- [Anonymous HTML edge caching vs. CSP nonces](./anon-html-edge-caching-csp.md) — why anon HTML is cacheable despite the per-request CSP nonce, and the placeholder-nonce safety argument
- [Backend rules](../../../backend/AGENTS.md) — service and data conventions
- [Web rules](../../../web/AGENTS.md) — UI and routing conventions
