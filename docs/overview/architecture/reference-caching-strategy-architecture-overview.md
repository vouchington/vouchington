# Caching Strategy reference

[Back to Caching Strategy](caching-strategy.md)

## Architecture Overview

```
                        +------------------+
                        |   CloudFront     |
                        | (static assets,  |
                        |  images)         |
                        +--------+---------+
                                 |
User -----> CF Worker (gateway, always runs) ----+----> Next.js (HTML pages)
              |                                  |
              | (cacheable audiences)            |
              v                                  |
        CachedOrigin (Workers Cache,        <----+
        runs only on a platform MISS)
              |
              +----> Backend API
                       |
                       +----> Valkey (entity + search cache)
                       |
                       +----> PostgreSQL
```

## Asset Routing

| Path              | Ordinary local development                        | Playwright CI                                   | Staging / production                                             |
| ----------------- | ------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| `/_next/static/*` | HTTP: Next.js directly; HTTPS: same-origin Worker | Same-origin CF Worker -> Next.js                | CloudFront CDN via `NEXT_PUBLIC_ASSET_PREFIX`                    |
| `/images/*`       | Browser -> image-lambda direct (`IMAGE_ORIGIN`)   | Browser -> image-lambda direct (`IMAGE_ORIGIN`) | Browser -> `images{,-staging}.voucha.ai` -> CloudFront -> Lambda |
| `/sideload/*`     | Browser -> image-lambda direct (`IMAGE_ORIGIN`)   | Browser -> image-lambda direct (`IMAGE_ORIGIN`) | Browser -> `images{,-staging}.voucha.ai` -> CloudFront -> Lambda |

See [Worker caching architecture](../infrastructure/cloudflare-worker/reference-caching-architecture.md)
for the CI asset route shared by Playwright and web-integration tests.
