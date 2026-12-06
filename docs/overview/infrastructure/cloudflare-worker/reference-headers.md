# Headers

[Back to Cloudflare Worker](README.md#headers)

The Worker consumes incoming `CF-Connecting-IP` to stamp `X-Forwarded-For`, then defensively
removes the original header before origin fetches. Same-zone Cloudflare subrequests may regenerate
`CF-Connecting-IP` after that fetch boundary, so the backend origin guard verifies Worker
provenance and trusts Worker-stamped `X-Forwarded-For` first. The Worker sanitizes client-supplied
forwarding, rewrite, and method-override metadata before proxying. `X-Forwarded-Host`,
`X-Forwarded-Proto`, and `X-Forwarded-For` are overwritten with the Worker-trusted values. Other
client-controlled proxy and method-override headers are removed entirely so origins never see
spoofed metadata or methods.

`Content-Security-Policy` is added by the edge after cache lookup for web routes. Shared cache
entries strip origin `Content-Security-Policy` and `Content-Security-Policy-Report-Only` headers so
a nonce-bearing policy from one request cannot be replayed from cache on another request.

The edge preserves the origin's exact `Referrer-Policy: no-referrer` value on OAuth broker
callbacks and keyed RSS requests. This keeps callback codes, OAuth state, and RSS API keys out of
subsequent `Referer` headers without trusting arbitrary origin policies or unrelated routes.

`Link` discovery headers must advertise only public unauthenticated resources. `/llms.txt` and
`/.well-known/api-catalog` may also name the exact authenticated agent interfaces listed in
[Agent Access](../../../requirements/platform/agent-access.md). Do not include any other
authenticated/private routes, internal URLs, or RSS `apikey` query strings.
