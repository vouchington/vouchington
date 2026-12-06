# Caching Architecture

[Back to Cloudflare Worker](README.md#caching-architecture)

See [docs/overview/architecture/caching-strategy.md](../../architecture/caching-strategy.md) for the full caching strategy.

Key points for this worker:

- Next.js does not set `Cache-Control` headers -- the CF Worker is the sole HTTP caching layer
- CSP is not stored in shared cache entries; web responses receive the current request's CSP after
  cache lookup

### Cache Key Separation

Workers Cache keys each dispatch by the named entrypoint and Worker version, the canonical request
URL, and `ctx.props`. The gateway passes `audience` in `ctx.props`, so bot, anonymous, and static
responses occupy independent partitions without rewriting the public URL. Anonymous and bot
requests each warm only their own partition; there is no cross-population write. `cross_version_cache`
is intentionally absent from the private deployment manifest, so a deployment does not opt into sharing cache
entries across Worker versions.
