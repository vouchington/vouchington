# Anonymous HTML edge caching vs. CSP nonces

Anonymous SSR HTML is cached at the edge (Cloudflare Workers Cache) despite Vouchington's strict
per-request CSP nonce. This page records why that is safe and where the safety argument stops.
The Worker owns the cache-fill and CSP policy; its published edge package supplies the generic
nonce-rewrite primitive used when cached HTML returns to a client.

## Problem

The CSP header must agree with every inline `<script nonce>` in the body. A shared cache entry
freezes one visitor's nonce into the body, so serving it to others either breaks every inline
script or forces CSP to be relaxed.

## Decision: placeholder nonce plus edge rewrite

The origin stamps a secret, per-deploy placeholder nonce into the cacheable body, so the same bytes
are valid for every client. On the way out the gateway streams a replacement of the placeholder with
a fresh per-request nonce, and rebuilds the CSP header independently with that nonce. One CSP
enforcement point stays in the gateway.

Rejected alternatives:

- **`unsafe-inline` on anonymous pages.** Makes the HTML sanitizer the only defense on the public
  surface that search engines and scanners hit, permanently.
- **Not caching anonymous HTML.** Caching it is a hard requirement.
- **Hash-based CSP, `strict-dynamic` or SRI.** Deferred, see below.

## Why the cache key can ignore the visitor

Anonymous personalization is `localStorage`-only and the cache key is the URL plus audience, RSC and
locale, never cookies. The anonymous body carries no CSRF token (Vouchington uses none by design), no
session identity (session cookies are applied on the gateway's out-path, never on the cacheable
response), no geo or IP personalization, and a stable empty feature-flag sentinel that depends on
cookies being stripped for cacheable audiences. The one per-request value that must be handled is
the nonce. Sentry trace meta is kept out of cache fills at render time; the gateway's strip is only
a deploy-overlap safety net, because the Worker and web deploy independently.

## Safety properties

- **Fail-closed for script execution.** The CSP header is always rebuilt with the real nonce, so if
  a body rewrite missed, inline scripts carry the placeholder, mismatch the header and are blocked.
  A miss degrades the page; it does not open XSS by itself.
- **Fail-open for placeholder secrecy.** A missed rewrite leaks the placeholder, and an attacker who
  knows it could inject `<script nonce="<placeholder>">` that the rewrite then promotes to a valid
  nonce. The placeholder's secrecy is therefore load-bearing, and a disclosure is a security
  incident that degrades the nonce layer to sanitizer-only until rotation.
- **Rotation bounds disclosure.** The placeholder is regenerated every deploy and held as a Worker
  secret, so a leak is limited to one deploy window. Rotation also invalidates placeholders baked
  into already-cached HTML.
- **Non-HTML responses never skip the rewrite.** A document response with a missing or non-HTML media
  type is rejected as a no-store error, so a metadata mistake cannot cache or disclose the placeholder.

## Admission of dynamic documents

The production standalone build returned `private, no-cache, no-store, max-age=0, must-revalidate`
for a signed-out homepage fill. Workers Cache rejected it even though the gateway reported
`DISPATCHED`. The [web smoke test](../../../cloudflare-worker/scripts/check-html-cache-fill.mts)
now checks the actual origin response through the Worker finalizer, including the nonce and tags.
Only a deployed repeat request can prove a platform hit. Local Wrangler calls the named entrypoint
on every dispatch.

The gateway strips client request-kind headers and supplies `cache-fill` only on the shared path.
The [web proxy](../../../web/proxy.ts) sets `x-voucha-public-document: 1` on credential-free
GET fills of [two routes](../../../web/lib/api/server/public-document.ts). The Explore index
uses only the root layout's data. Plans also reads the membership catalog. React's request
cache shares that exact read and its failure with the page.

The [root layout](../../../web/app/root-layout-data.ts) marks the opening HTML tag only
after config, translations and page data load without a fallback. The Worker checks the exact
opening bytes and consumes the header before storage. Later markup cannot opt in a page.
A missing or changed prefix leaves the response private. Only a 200 HTML response with a
configured placeholder and the exact Next.js policy above can shed that policy. A different
directive, new cookie or unsupported Vary still prevents storage. Browser HTML remains no-store.

Home, post lists, detail pages, topic tabs, search and landing pages can have independently
streamed reads. A failure can still produce a 200 page with empty sections. Keep those routes
private for both people and bots until [the renderer can confirm completion](https://github.com/vouchington/vouchington/issues/10825).

## Exclusions

| Request                                                                     | Reason to keep it out of the shared response                                                                                                                                                                                 |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login, renewal, callback and consent                                        | Authentication state or fresh challenges are specific to a request.                                                                                                                                                          |
| Referral attribution or feature flag override                               | A hit skips the attribution action or loses the visitor's override.                                                                                                                                                          |
| Review and experience details                                               | Links and series neighbors can change visibility independently. Recheck these fields live before displaying them if the rest of the page becomes shared.                                                                     |
| Mixed post lists, community feeds and topic posts or experiences            | The API checks for series previews before granting public eligibility. The web proxy runs before rendering and cannot see that choice. Keep the HTML private until the renderer can carry that decision through.             |
| Native REST requests                                                        | The [client marker](../../../cloudflare-worker/src/client-info.mts) selects a wire contract. The shared request reconstructs web identity. Require demonstrated representation parity or a separate client key before reuse. |
| Unlisted pages, including private collections, staff tools and action forms | No affirmative public document contract. Topic roots redirect to a tab, so measure the final tab.                                                                                                                            |

### RSC navigation

On the local Worker a signed-out homepage request with `RSC: 1` redirected to `/?_rsc`.
Adding `Next-Router-Prefetch: 1` selected a different `_rsc` value. Both returned
`text/x-component`, varied by router tree, prefetch and segment prefetch, and bypassed the cache.
The [dispatch URL](../../../cloudflare-worker/src/cache-dispatch-url.mts) drops `_rsc` and
the [RPC request](../../../cloudflare-worker/src/cache-dispatch.mts) omits those router headers.
Consequently the two variants collapse to the same URL and the origin would receive an HTML
request. Keep bypassing them until the key and forwarded state agree, nonce behavior is verified
on navigation, and measured reuse justifies the number of variants. Check prefetch, navigation
from different trees, locale changes and login transitions separately on staging.

## Deferred: hash-based CSP

Hashing inline scripts once at cache-fill would remove the per-serve rewrite and the placeholder
secret entirely. It is deferred because it moves per-page CSP state into the cache, needs byte-exact
tokenizing of Next's inline flight scripts, forces two CSP shapes (hash for cached HTML, nonce
elsewhere), and flips the failure mode from "recoverable by rotation" to "a broken page cached until
purged". SRI does not help because it only covers external bundles, and `strict-dynamic` does not
trust parser-inserted sibling inline scripts.

See [Caching strategy](./caching-strategy.md) for the `Cache-Tag` purge path.
