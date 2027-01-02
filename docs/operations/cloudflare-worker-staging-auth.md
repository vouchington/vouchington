# Staging Worker Authentication

This public guide defines the application-owned authentication boundary for staging. Provider
controls, environment endpoints, access groups, credentials, and deployment commands are maintained
in private `vouchington-infra` operator runbooks.

## Behavior

- `BASIC_AUTH_CREDENTIALS` enables the gate. An unset or empty value disables it; any malformed
  configured entry keeps the gate enabled and fails closed with `401`.
- Covered requests consume the identity rate limiter before credentials are checked. A rejected
  request therefore returns `429` before an authentication response. Geo-blocked requests are
  rejected with `403` before this gate, so they do not consume the limiter or receive a Basic
  challenge.
- Every staging control header is stripped before origin, cache, or service-binding forwarding, so
  credentials and fault controls cannot reach application logs or affect cache keys.
- A browser page navigation that logs in with ordinary Basic credentials also receives a login
  cookie, so a browser restart or a background request does not ask again. Clients that send Basic
  credentials on every request keep working and need no cookie.
- Method-scoped exemptions are `BASIC_AUTH_EXEMPT_METHODS_BY_PATH` in
  [`basic-auth.mts`](../../cloudflare-worker/src/basic-auth.mts); a wrong-method request is not exempt.

## Login cookie

[`staging-login-cookie.mts`](../../cloudflare-worker/src/staging-login-cookie.mts) owns the cookie
and `checkStagingAccess` in
[`basic-auth.mts`](../../cloudflare-worker/src/basic-auth.mts) owns when it counts.

- `__Host-vouchington-staging-login` is `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/` and lasts 30
  days, without sliding renewal. The value is a version, an expiry and an HMAC-SHA256 over both, so
  it holds no username or password. The Worker checks the signed expiry itself.
- It is set only after a valid ordinary Basic login on a page navigation
  (`Sec-Fetch-Mode: navigate`) that brought no valid cookie. A secondary-header login, a script
  request and an exempt path never receive it.
- It is accepted only when the request has neither an `Authorization` header nor the secondary
  staging-auth header. Wrong explicit credentials still receive `401`, and a malformed credential
  list rejects cookies too.
- The Worker removes it from every request before WebSocket forwarding, session handling, cache
  decisions, origins and service bindings. A response that sets it is `no-store`.
- The signing key is the `user:password` entry that logged in. Removing or changing that entry ends
  its cookies, and there is no other way to revoke a single cookie. A stolen cookie also lets its
  holder test password guesses offline, so staging passwords must be long and random.
- With the gate off (production and local), the cookie is never set and grants nothing.

## Operator contract

- Use the approved staging identity and verify the target environment before
  a diagnostic or deployment action.
- Grant only the minimum read, deploy, or tail capability needed for the
  authorized task; do not substitute a broader identity after denial.
- Treat Worker access credentials and access-control configuration as secrets.
  Never include them in source, tickets, logs, or public documentation.
- Rotation is a two-deployment operation: add the replacement credential, validate it, then remove
  the retired credential. Follow the private runbook for provider-specific commands.
- Retiring a credential also signs out every browser whose login cookie came from it. Those
  browsers log in again with the replacement. To end all cookies at once, replace every entry.

## Verify

After an authorized staging change, observe all of the following without recording credentials:

1. An unauthenticated covered request receives `401` with a Basic challenge, while an intentionally
   rate-limited request receives `429` first. A geo-blocked request receives `403` before either.
2. Both the retained and replacement credentials work during rotation; only the replacement works
   after retirement.
3. A Bearer request with the secondary staging-auth header reaches the backend, and the backend does
   not receive that secondary header.
4. Representative method-scoped machine and discovery exemptions reach their own authentication or
   route boundary; the same paths with a wrong method remain gated.
5. A browser page load after one login receives the login cookie, page loads and API requests then
   succeed without a new prompt, including after a browser restart. A request with the cookie and
   wrong explicit credentials receives `401`, and a cookie from a retired credential does too.
6. The protected edge-cache canary exercises a cache miss/hit and each supported fault kind without
   exposing control headers or changing the cache key.

Record authorization, scope, environment, validation result, and expiry in the private operator
record. If any check fails, stop the rollout and use the private rollback procedure.

## Public cache reuse

**Public cache reuse** samples home, Explore, countries JSON, a missing page and a redirect for both signed-out visitors and bots hourly in each
enabled environment. Production and staging opt in independently. Manual dispatch on main
can run only the staging job, and only when enabled.

**Production.** Leave the repository variable `PRODUCTION_CACHE_PROBE_ENABLED` unset until
launch. After deploying production, run
`node cloudflare-worker/scripts/check-public-cache.mts https://voucha.ai` once. If all ten
route and audience pairs pass, set `PRODUCTION_CACHE_PROBE_ENABLED` to `1` to start hourly checks. Until then,
the workflow provides no production coverage.

**Staging.**

1. Leave the repository variable `STAGING_CACHE_PROBE_ENABLED` unset during setup. The staging
   job skips before its environment resolves.
2. Follow the private operator checklist to create the staging environment, restrict it to main
   and configure the probe credential there. Update the inventory entry to `provisioned: true`
   with `requiredEnvironment: 'staging'` and verify the secret scope and branch policy.
3. Set `STAGING_CACHE_PROBE_ENABLED` to `1` and dispatch on main. Missing access now fails
   the staging job before any request. Unset the variable before removing the environment.
   Never supply application credentials, cookies, URL overrides or fault headers.

Staging makes one signed-out request to `/api/v1/posts?post_types=review&limit=1`. It reuses
one public review for both audiences in all three rounds. If the lookup fails or returns no usable
review, the report says `review SKIPPED`. The other samples still run and can fail independently.
A skip alone is inconclusive and cannot clear an issue. Never print the slug or URL.

Each round runs the pairs concurrently, with two sequential requests per pair. Production makes
60 requests. Staging makes 73 including discovery, or 61 when review sampling is skipped.
The ten-second request deadlines allow up to 60 seconds in production or 70 seconds in staging of network waits across three rounds
and discovery, within the two-minute sampling step.

Read the three pairs for each route and audience in order. The job uses one runner per environment and
reports only a region code and bounded outcomes. Three failed pairs on **one route and audience** in one
sample turn the job red and open or update one `testing` issue per environment. This gives a cold
fill and an isolated eviction room to recover. A healthy final pair for every route and audience closes the
issue. Otherwise a partial failure or mixed-region failure leaves the issue alone. Check Actions
for setup failures and inconclusive samples. Without region information, treat repeated transport
errors as availability failures and verify connectivity first.

| Pair or outcome                    | Diagnosis and action                                                                                                                                                                                                                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MISS/HIT or HIT/HIT                | Normal cold fill or warm reuse. No action. A stale hit may refresh in the background.                                                                                                                                                                                                                          |
| BYPASS or WRONG_AUDIENCE           | The request took another path. Verify the expected audience, browser headers, locale and absence of session or native markers. Preserve intended privacy exclusions. Check Worker routing if a clean probe still bypasses.                                                                                     |
| REJECTED                           | For missing and redirect, first verify the gateway deployment supports short-lived result labels. Otherwise the entrypoint declined storage. Check origin status, public cache policy, HTML acknowledgement, Vary and the presence of Set-Cookie. Correct the origin contract only for genuinely shared bytes. |
| Repeated second MISS               | Confirm one region, stable cache key, language, audience and release. Check expiry, eviction and fill completion. If unchanged, investigate Worker cache writes and compare the last healthy release. Escalate through the tracking issue.                                                                     |
| redirect with repeated second MISS | If other routes pass in one region, Cloudflare may not store the 308. Check fill completion and the 30-second lifetime. Three failed pairs for one audience turn the job red each hour and update one testing issue per environment until recovery.                                                            |
| missing or redirect ERROR          | Check for a gate challenge, then verify public HTML 404 at `/unknown/missing-page` and 308 at `/data-points` with same-origin Location `/experiences`. The monitor never follows redirects.                                                                                                                    |
| UNKNOWN or ERROR                   | Verify both Worker versions and marker preservation. Check status, content type, staging gate, rate limits and transport before attributing a miss.                                                                                                                                                            |

Use the [probe contract](../overview/infrastructure/cloudflare-worker/reference-caching.md#checking-real-cache-reuse)
to interpret results. Dispatch alone proves no reuse. Keep request identifiers, URLs, response
bodies, cookies and credentials out of reports. The synthetic canary exercises a separate path.

## Availability during a deploy

The **Staging availability during a deploy** workflow shows whether signed-out requests fail while a
deploy replaces the API. It sends about five read-only requests a second and fails if any request
fails. It shares the `STAGING_CACHE_PROBE_ENABLED` opt-in and login of the
[public cache check](#public-cache-reuse), and is skipped while that variable is unset.

Run it from `main`, wait for the "Sending" log line, then start the deploy. Pick a duration that
covers the whole replacement: 2, 5 or 8 minutes. The job is limited to 10 minutes, so a longer
deploy needs a second run, and requests sent between runs are not measured. Match the listed UTC
timestamps against the deploy timeline.

Half the requests are pages for a topic or community that never existed, so the web server must ask
the API over ECS Service Connect each time. A 404 is success, and a failed API call makes the page
a 500. The rest read the API through the load balancer or call `/infra/ping`. A run with any 401 or
429 is invalid: the probe was refused and tested nothing.

A clean run does not cover:

- reads whose failure the page hides, such as the layout's feature flags and content limits
- writes, signed-in requests, streamed sections and WebSockets
- errors less frequent than the run can catch: judge several replacements, not one

Every API route it reads allows 180 anonymous requests a minute for each address. The probe uses at
most 120, so do not lower `anon_read` below that while measuring.
