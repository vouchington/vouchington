# Request Client Information

Interactive first-party requests under `/api/**` carry a client family, platform, app version, and
optional SDK version. The backend combines those self-asserted telemetry fields with a device ID
from the verified `dt` token and an IP address from the first `x-forwarded-for` value. The backend
origin guard verifies Worker provenance before this listener runs, so it trusts the Worker-stamped
forwarding header ahead of `cf-connecting-ip`. The listener still falls back to
`cf-connecting-ip` for direct Cloudflare-to-backend paths, then to the peer socket for local
callers. The Worker removes the original header before origin fetches, but same-zone Cloudflare
subrequests may regenerate it.

```mermaid
flowchart LR
  C[Web or native client] --> W[Trusted edge]
  W --> O[Origin guard]
  O --> V[Client-info validation]
  V --> A[AsyncLocalStorage request context]
  A --> API[API handlers and services]
  A --> E[Error and Sentry enrichment]
```

Edge-authenticated requests marked `x-voucha-request-kind: bot` or `cache-fill` are exempt; the
origin guard runs first, so callers cannot use that internal marker to bypass backend validation
directly.

The edge treats any request carrying `Sec-Fetch-Site`, `Sec-Fetch-Mode`, or `Sec-Fetch-Dest` as
browser-shaped, removes every client-supplied `x-voucha-*` client header, and stamps `web`/`web` only
when one of two kinds of browser evidence holds:

- **Same-origin app request:** `Sec-Fetch-Site` is `same-origin`, and any `Origin` or `Referer`
  that is present resolves to the incoming request's origin. `Origin: null`, which browsers send
  under a `no-referrer` policy, counts as absent; a foreign or unparseable value disqualifies.
- **Top-level navigation:** a `GET` or `HEAD` with `Sec-Fetch-Mode: navigate` and
  `Sec-Fetch-Dest: document`, from any site. OAuth broker callbacks (`/auth/callback/<provider>/broker`)
  and the Bluesky callback (`/api/v1/auth/bluesky/callback`) arrive this way from the provider.

`same-site` requests from sibling hosts and other cross-site subresource use of `/api` are not
supported web traffic and stay unstamped. Browser-shaped requests that fail both checks reach the
backend with no client metadata. Requests without Fetch Metadata keep explicit native metadata, but
a bare `x-voucha-client: web` claim is removed because the web app never sends it through the edge:
server rendering, the web proxy, and the localization smoke probe call the backend directly with
`CF_WORKER_SECRET`. Server rendering must therefore set the internal `API_BASE_URL`; a public
`NEXT_PUBLIC_API_BASE_URL` fallback that routes through the edge loses its `web` classification.
Headerless callers are left unstamped so backend enforcement rejects them instead of silently
classifying an unknown client as web. The published edge package provides the generic browser
evidence check; the Worker supplies Vouchington's route and header policy.

Any non-browser caller can forge these headers, so `web`, `swift`, and `dotnet` stay
telemetry-grade. Nothing public is derived from them; public provenance labels come only from the
authenticated credential. Before enabling enforcement, confirm in observe logs that valid web
traffic still arrives stamped.

## Request Origin

MCP authentication keeps the public `client_id` separately for its credential audit; it is never
written into a provenance foreign key. The validated OAuth principal supplies the internal row UUID
for provenance. [Content provenance](../../requirements/content/content-provenance.md) maps the
origin to the channel that new content records.
