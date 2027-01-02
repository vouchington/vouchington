# Rate Limiting reference

[Back to Rate Limiting](rate-limiting.md)

## Layer 4: Per-Route Rate Limiting (Backend)

Per-route rate limiting with composite identity tracking across IP, device, session, user, and API key dimensions. Applied at the route handler level via `ctx.applyRouteRateLimit()`.
Standard required-auth helpers apply the per-route limit before returning `401 Unauthorized` for
anonymous requests, so logged-out traffic cannot bypass route quotas.
`@vouchington/rate-limit` owns charging, key construction, and context settlement; Vouchington injects
route categories, identity selection, thresholds, and fail-closed decisions.

### Thresholds

**Authenticated users**: trust tier thresholds from Layer 3 × route `multiplier`.

For signed-in browsers, the user, session and device check runs first. Only requests that pass it count toward a separate address ceiling of the personal threshold × `route-rate-limit-config.signed_in_ip_multiplier` (default 10). The original address limit still applies to routes outside `/api/v1/` and to authentication, OAuth, session, attestation, email, community invite, verification and recovery paths (see `keepsAddressLimit` in `backend/services/route-rate-limits/eligibility.mts`). Beacon, OAuth callback, fail-closed, API key and email-based checks also keep the original limit.

Signed-in browser attempts refused solely because a low-score bot challenge token is missing draw on a separate bucket configured by `route-rate-limit-config.bot_challenge_attempt_max_requests` and `bot_challenge_attempt_window_seconds` (default 30 per 60 seconds personal, × `signed_in_ip_multiplier` per address) rather than the route bucket. Wrong or used-up tokens, signed-out requests, API keys, email-based checks, fail-closed routes, and every route excluded above plus invitation routes keep the normal route limits.

**Anonymous users**: DynamicConfig `anon_{category}` thresholds × route `multiplier`.

Categories are `read`, `write`, `sensitive`, `oauth_callback` (shared provider callback ingress only), and `beacon` ([reader events](analytics-pipeline.md#reader-events), signed in or not); defaults live in DynamicConfig.

Marking content read or unread is a write that uses the `read` category in its own buckets, because
a reader opens or scrolls past articles as fast as they read them. Other bookmark actions, such as
follows and saves, keep the `write` threshold.

After validating the batch cap, the route charges one unit per submitted article against
`PUT:/api/v1/bookmarks/batch/articles` in `ROUTE_REGISTRY`. Its multiplier scales the account's
read threshold. Over-cap requests consume only the request allowance.
A refused batch marks nothing and uses none of that article allowance. Keep the article threshold above the
batch cap (`bookmarks-work-config.set_bookmark_max_targets`), or a full batch is never admitted.

The OAuth authorization completion POST is an explicit `read` exception. While an exchange is
pending, clients follow its `Retry-After` response for the whole authorization lifecycle; the credential-bound, idempotent route therefore receives the anonymous read quota. Authorization creation and other auth mutations remain `sensitive`. The provider broker
callback instead uses a dedicated, dynamically configurable source-IP quota,
independent of authenticated trust tiers and attestation multipliers. This avoids exhausting a
shared sensitive bucket for users behind one NAT while the random, single-use state remains the
callback authentication boundary.

The same namespace owns the ActivityPub inbox's pre-verification attempt limits:
`activitypub_inbox_attempt_*` limits structured attempts per trusted source IP. After required headers and a
parseable claimed hostname, the route atomically charges this bucket before the server block check, body, actor
fetch, or signature work. This prevents spoofed hostnames from creating independent unauthenticated
buckets. It also owns the signature-authenticated sender limits:
`activitypub_inbox_*` limits accepted deliveries per hostname. Both take effect through DynamicConfig
without a deploy. The inbox checks an existing authenticated-hostname bucket before reading the
body and increments it only after the HTTP signature verifies, so invalid signatures consume the
attempt bucket but not the valid-delivery allowance. Both limiter scopes report failures and fail
open.
Because the edge sees only a shared egress IP rather than the authenticated remote hostname, exact
`POST /ap/inbox` does not consume either Cloudflare mutating bucket. This is not a federation-wide
exemption: the classifier requires the exact method and path, and the backend charges its trusted
source-IP attempt bucket before expensive work, then charges the hostname delivery bucket only
after signature verification succeeds.

WebSub hub callbacks (`GET` and `POST /api/v1/websub/subscriptions/<id>`) skip the edge buckets for
the same reason: one hub sends for many feeds from few addresses. The route charges its own
source-IP bucket, set in `rss-feed-websub-config`, before it reads the row or the body.

The public federation reads (WebFinger, actor documents and NodeInfo 2.0) have no session, so they
charge the anonymous read quota by source IP alone. A remote server that resolves many handles
shares one bucket per route.

### MCP usage quota

The two MCP routes add an outcome-based quota on top of the attempt-based limit above. The
attempt-based limit is unchanged and still counts every request, including rejected ones, so abuse
protection covers all traffic. The usage quota counts only requests the API served, so a client is
never charged for a failure that was ours. Valkey is the only store: there is no usage table and no
durable ledger.

- **Unit**: one HTTP request. A JSON-RPC batch is one unit.
- **Settlement**: the quota is charged, and the usage event emitted, when the response closes,
  because only then is the real status known. A client that disconnects before any response header
  was sent has no status and is skipped.
- **Bucket**: `rate-limiter:usage-quota:{<surface>:<scopeClass>:user:<userId>}`, a sliding window
  per owner, surface, and scope class. `mcp_admin` shares the `mcp_user` key, and MCP's scope class
  comes from the credential's scopes (so write-capable MCP credentials charge reads to `write`).
  Every API key and OAuth grant of one user draws on the matching allowance, so minting more
  credentials does not widen it. No key, token, or credential hash appears in the bucket id.

- **Enforcement**: a read-only check runs before the call. An exhausted quota returns `429 Usage
  quota exceeded` with `Retry-After` set to the full window, records an MCP audit
  entry with outcome `rate_limited`, and is not charged. Because the charge happens after the
  response, concurrent in-flight requests can overshoot the limit by at most their own number. The
  check fails open on a Valkey error and reports it through `onError`. The `enabled` kill switch
  turns off enforcement and charging; the usage event is still emitted.

### Exemptions

`POST /api/v1/auth/logout` is exempt from backend per-route rate limiting. Logout must clear or
revoke the current session even if the browser or IP has already exhausted mutating-route buckets.
It never reaches the REST usage meter either.
