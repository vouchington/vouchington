# Caching Architecture

[Back to Cloudflare Worker](README.md#caching-architecture)

See [docs/overview/architecture/caching-strategy.md](../../architecture/caching-strategy.md) for the full caching strategy.

Key points for this worker:

- The Worker stores [public HTML fills](../../architecture/anon-html-edge-caching-csp.md#admission-of-dynamic-documents)
  for 30 seconds without stale serving for signed-out readers. Crawler copies keep their one-day
  lifetime and the usual stale serving during revalidation or on error.
- CSP is not stored in shared cache entries; web responses receive the current request's CSP after
  cache lookup

### Cache Key Separation

Workers Cache keys each dispatch by the named entrypoint and Worker version, the canonical request
URL, and `ctx.props`. The gateway passes `audience` in `ctx.props`, so bot, anonymous, and static
responses occupy independent partitions without rewriting the public URL. Anonymous and bot
requests each warm only their own partition; there is no cross-population write. `cross_version_cache`
is intentionally absent from the private deployment manifest, so a deployment does not opt into sharing cache
entries across Worker versions.

[`getCacheDispatchUrl`](../../../../cloudflare-worker/src/cache-dispatch-url.mts) removes query
parameters the response does not depend on, so they cannot split the cache. Fixed documents keep none,
and `/rss/*` keeps only the parameters in
[`RSS_FEED_PARAMS`](../../../../ts-shared/cache/rss-feed-params.mts), the list the backend feed
handlers read from. Other routes drop only marketing and RSC parameters.
