# Geo-Blocking

[Back to Cloudflare Worker](README.md#geo-blocking)

The blocked countries are a Worker environment variable, `GEO_BLOCKED_COUNTRIES`: comma-separated
ISO 3166-1 alpha-2 codes, set per environment. When it is empty or unset, no country is blocked and
the rules below do not apply.

- `CF-Ray` absent (local dev / CI, no Cloudflare in front) → request allowed regardless of `CF-IPCountry`
- `CF-Ray` present + `CF-IPCountry` missing → `403 Access denied` (fail-closed: anomalous edge request)

Blocking happens before cookie parsing, JWT verification, staging Basic Auth, and rate limiting. A blocked request therefore receives `403` without consuming the staging identity limiter or receiving a Basic challenge. Maintenance mode still answers first.
