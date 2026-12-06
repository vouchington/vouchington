# Dev/CI vs. Production Differences

[Back to Cloudflare Worker](README.md)

| Feature                        | Production (Cloudflare Edge)                          | Dev/CI (Miniflare/workerd)                                                             |
| ------------------------------ | ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Rate limiter bindings          | Real Cloudflare Rate Limiter                          | Absent (no-op)                                                                         |
| `cf-ipcountry` header          | Set by Cloudflare                                     | Absent — and `cf-ray` is also absent, so geo-blocking is disabled in dev/CI            |
| `cf-connecting-ip`             | Set by Cloudflare                                     | Absent                                                                                 |
| Named-entrypoint Workers Cache | Cloudflare edge cache with platform HIT/MISS behavior | Local Wrangler dispatches to `CachedOrigin` but does not reproduce a true platform HIT |
| Inspector                      | N/A                                                   | workerd inspector on random port                                                       |
| TLS                            | Cloudflare manages                                    | Optional local mkcert certs                                                            |

The CI setup step and `scripts/wrangler/start.mts` clear the Wrangler runtime directory before Wrangler starts because stale persisted worker cache has caused false failures.
