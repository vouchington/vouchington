# Routing

[Back to Cloudflare Worker](README.md#routing)

The gateway (`src/index.mts` / `src/request-handler.mts`, then `src/admitted-request.mts`) walks the gates below in order before a
request ever reaches the routing table; only requests that pass every gate reach the cache
dispatch decision at the bottom. An unservable sitemap path (for example `/sitemap/foo`) leaves the
walk right after `getRouteTarget`: it gets the identity rate limit, then the unknown-bot bucket, then
a 404, without reaching cache policy or dispatch.

```mermaid
flowchart TD
    A[Incoming request] --> B{WebSocket upgrade?}
    B -- yes --> B1["Local HMR allowed, else rejected"]
    B -- no --> C{"Maintenance (503), then geo-block (403), then staging basic-auth or login cookie (429/401)"}
    C -- gated --> C1["Short-circuit response"]
    C -- pass --> D{"Special intercept? (/monitoring, /infra/cache-purge)"}
    D -- yes --> D1["/monitoring: rate-limit then Sentry tunnel; /infra/cache-purge: secret-gated, no rate limit"]
    D -- no --> E["getRouteTarget: backend/web/sitemaps"]
    E --> U{"Unservable sitemap path?"}
    U -- yes --> U1["Identity rate limit, then unknown-bot bucket (429), else 404"]
    U -- no --> H["getCachePolicy: bot/anon/authenticated/bypass"]
    H --> F{"Identity rate limit exceeded?"}
    F -- yes --> F1["429"]
    F -- no --> G{"Static inline path?"}
    G -- yes --> G1["Served inline"]
    G -- no --> I{"canDispatchToCache?"}
    I -- yes --> J["Dispatch to CachedOrigin (cache HIT/MISS)"]
    I -- no --> K["Origin bypass: proxy directly"]
```

Most image delivery does not go through this worker. DNS for `images.voucha.ai`
and `images-staging.voucha.ai` resolves directly to CloudFront (unproxied
CNAME), and the web image URL builder (`web/lib/utils/image-url.ts`) mints
absolute URLs against those hosts.
