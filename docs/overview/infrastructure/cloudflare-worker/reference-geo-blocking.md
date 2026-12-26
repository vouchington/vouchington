# Geo-Blocking

[Back to Cloudflare Worker](README.md#geo-blocking)

The blocked countries are a constant, `GEO_BLOCKED_COUNTRIES` in
`cloudflare-worker/src/inline-responses.mts`. They apply in every environment behind Cloudflare.

- `CF-Ray` absent (local dev / CI, no Cloudflare in front) → request allowed regardless of `CF-IPCountry`
- `CF-Ray` present + `CF-IPCountry` missing → `403 Access denied` (fail-closed: anomalous edge request)

Blocking happens before cookie parsing, JWT verification, staging Basic Auth, and rate limiting. A blocked request therefore receives `403` without consuming the staging identity limiter or receiving a Basic challenge. Maintenance mode still answers first.
