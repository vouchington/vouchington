# Rate Limiting

[Back to Cloudflare Worker](README.md#rate-limiting)

The exact delivery route `POST /ap/inbox` bypasses both the generic pre-cache mutating limiter and
the unknown-bot post-cache mutating limiter. The backend first applies a runtime-configurable
trusted-source-IP attempt limiter, then refuses blocked servers and their subdomains, verifies the HTTP signature,
and applies the separate runtime-configurable authenticated-hostname ActivityPub inbox limiter;
wrong methods, trailing slashes, and neighboring `/ap/inbox/*` paths remain edge-rate-limited.

WebSub hub callbacks bypass the same limiters: `GET` and `POST` on
`/api/v1/websub/subscriptions/<uuid>` only. The backend applies its own source-IP limiter first.

### Pre-cache Browser Limiting

Pre-cache identity rate limiting treats browser traffic as anonymous/generic because the edge cannot
check Valkey-backed session revocation. Authenticated trust-tier limits are enforced by backend
route rate limiting after authoritative auth resolution. Anonymous traffic uses the shared
`RATE_LIMITER_GET_HEAD` / `RATE_LIMITER_MUTATING` bindings under the `anon` key prefix.

### Pre-cache Bindings

| Binding                      | Purpose                                                   |
| ---------------------------- | --------------------------------------------------------- |
| `RATE_LIMITER_GET_HEAD`      | GET/HEAD limiter for pre-cache browser traffic            |
| `RATE_LIMITER_MUTATING`      | Mutating limiter for pre-cache browser traffic            |
| `RATE_LIMITER_SERVER_ACTION` | Stricter mutating limiter for Next.js Server Action POSTs |

### Unknown Bot Rate Limiting

Unknown bot mutating requests run through the pre-cache anonymous/server-action limiter before the
post-cache bot limiter, so a spoofed generic bot user agent cannot bypass mutating rate limits.
