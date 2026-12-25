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

The staging cache canary and its fault controls are validated through the
[staging Basic Auth runbook](../../../operations/cloudflare-worker-staging-auth.md#verify).
