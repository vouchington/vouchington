# SEO Requirements

Public, crawlable pages carry full metadata and a visible `h1`; internal, authenticated, or
operational pages are `noindex, nofollow`. Metadata, breadcrumbs, and structured data are read from
`web/lib/seo` and the page code; this page records the rules behind them.

## Sitemap Alignment

Web indexability must stay aligned with sitemap eligibility. A post with a positive net vote score
is indexable and may appear in the sitemap; otherwise it must be `noindex` and absent from the
sitemap. Do not change one side without changing the other.

A user profile follows the same rule. A suspended account, or one without a username, is absent from
the sitemap and its profile must be `noindex`. The page stays reachable by direct link. The API
reports this as `is_search_indexable`.

A public landing page (`/@username` and `/@username/<slug>`) is indexable only when its owner's profile
is and it shows at least one public item. Accounts get an empty default page, so the web must not index
those. The landing-page API reports this as `is_search_indexable`.

The "Create your free page" line under a public landing page opens `/explore/referral-links`, which
explains the page before it asks a visitor to sign in.

`lastmod` appears only where the page has a content timestamp. Static pages omit it.

## Structured Data

- Anonymous posts and comments must omit the `author` field entirely.
- Comment structured data is truncated and capped to keep payloads reasonable.
- `/plans` is a public marketing page that intentionally omits breadcrumbs.

## Robots

- `robots.txt` must reference the sitemap
- `robots.txt` should disallow obvious internal route prefixes
- `/md/` is intentionally crawlable because `/llms.txt` advertises public markdown endpoints for agents; non-public markdown responses must still return 404 from the backend.
- The Markdown version of a public post, topic, profile or list is at its page URL plus `.md` (`/review/<slug>.md`, `/reviews.md`). The backend owns these URLs: the Worker sends every `.md` path to it unchanged, except under `/domain/` and `/url/`, where the name itself can end in `.md`.
- AI crawlers named in `robots.txt` and the Worker's known-bot tier share one list, so a crawler we invite is not rate limited as unknown
- Route-level `noindex` is still required even when `robots.txt` disallows a path
- A `noindex` page declares no canonical. Without one of its own it inherits the root canonical, which names the home page, so build its metadata with `createNoIndexMetadata` or `createUnlistedPageMetadata`.

## Machine-Readable Discovery

- `/explore` lists every landing page, grouped in `EXPLORE_GROUPS`. The footer links to it, and top-bar search finds each page by title.
- Topic landing pages (`ARTICLE_LANDING_SLUGS`) live under `/explore/<term>` with a `/md/explore/<term>` document. Name a page after its topic (`software-engineering`), never its audience (`developers`). Community posts may appear as small cards, never as the main content. Each page has its own route folder because a route inlines all the copy it can render. State only facts we can support: no invented statistics, and no issuer fees or offers that go out of date.
- A topic page may name `cards`: at most three items below its guide, with a link to the full list. Signed-out visitors see public items only. A member's cards can also include posts shared with signed-in members or followers, and the member's own restricted posts. The `/md` document links the same kind of items as a signed-out visitor sees. A failed read is reported and leaves the section out, on the page and in the document. A page with nothing to show leaves the section out. "Why Vouchington" has none ([#9623](https://github.com/vouchington/vouchington/issues/9623) lists what each page shows). The section comes last on the page, so nothing moves when it arrives.
- Search landing pages under `/explore/<term>` (for example `/explore/credit-card-data-points`) each answer one search intent, link to the guide that covers it, and have a matching `/md/explore/<term>` document. People find them through `/explore`, search, the sitemap and llms.txt. Add one only for an intent the existing pages do not answer: several pages for rewordings of the same query are scaled content abuse.
- Public experience guides under `/explore/<vertical>` have matching `/md/explore/<vertical>` documents from the same catalog copy. The guides use one canonical URL per vertical. Signed-out browsers and Markdown clients select a translation through `Accept-Language`.
- Guides, search landing pages and topic landing pages with an `experienceTemplate` show the three newest public experiences for their template below the written copy, with a link to `/experiences?template=<key>`. When none exist they ask for the first one. The Markdown version applies the `/md/posts` rule, so it leaves out posts without a positive score. The filtered list keeps `/experiences` as its canonical URL.
- An indexable topic's Experiences tab enters the sitemap and allows indexing once its public experiences reach `topic-experience-insights-config.index_minimum`. The sitemap and page metadata use the same setting. The page stays accessible with `noindex` below that minimum.
- `/llms.txt`, `/.well-known/api-catalog`, and HTTP `Link` headers must advertise only public unauthenticated resources. The one exception is the exact-path agent-interface allowlist in [Agent Access](../platform/agent-access.md): discovery documents may name those authenticated interfaces, and `Link` headers never do.
- Do not include any other authenticated/private routes, internal URLs, or bearer-token query strings such as RSS `apikey`.
- RSS endpoints may support API keys for identity rate limiting, but discovery surfaces must use only anonymous public feed URLs.
- **Single source of truth**: route classification is centralized in `@ts-shared/route-classification`. The Cloudflare Worker imports `isPrivateDiscoveryPath` and `ROBOTS_DISALLOW_PREFIXES` from this package; the web app imports `PUBLIC_STATIC_SITE_NAV_PATHS`, `INDEXABLE_TOPIC_SUBPAGES`, and `COMMUNITY_PUBLIC_RESERVED_SEGMENTS`. When adding a new private route, update `ts-shared/route-classification/patterns.mts` — not the individual consumer files.

## What We Deliberately Do NOT Do (and Why)

These tactics are sometimes suggested for "AI SEO" but are **explicitly listed as misconceptions** in [Google's AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide):

- **No special `/llms.txt` optimization for Google AI Overviews** — Google says `/llms.txt` does not improve visibility in AI Overviews. Vouchington does serve `/llms.txt` per the [llmstxt.org](https://llmstxt.org) spec as a discovery mechanism for `/md/*` routes and the user MCP server, but this is not a Google AI ranking signal.
- **No "chunked" content for AI consumers** — violates the spirit of people-first content.
- **No per-query-variation pages** — classified as scaled content abuse.
- **No FAQPage/HowTo schemas invented for AI** — only add these where the page genuinely is an FAQ or how-to.
