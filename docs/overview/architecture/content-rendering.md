# Content Rendering Rules

## Post Rendering by Author Type

- **Non-admin posts**: strict markdown (no raw HTML), `nofollow ugc` on external links, images proxied via the image host's `/sideload/v2/` route
- **Admin posts**: markdown + sanitized HTML (permissive allowlist, no `<script>`/`<iframe>`/event handlers), dofollow external links (`rel="noopener"`), images proxied via the image host's `/sideload/v2/` route

## Feed Items

Feed items render like non-admin posts. Their body is stored as Markdown and their description as
plain text; see [feed item HTML](html-markdown-rendering-passes.md#feed-item-html).

## Image Proxying

An uploaded image may be attached to posts and profile, topic, or community surfaces. When an
image reaches its placement capacity, existing attachments remain usable, but adding another
attachment is rejected. The recovery path is to remove an existing use of that image before
attaching it again; web presents this guidance for post, profile, and topic image updates.

Browsers request external images from the dedicated image hostname directly, bypassing both the
apex Cloudflare Worker and Next.js image optimization.

`UrlEmbed` exposes safe display fields (`title`, `description`, and `provider_name`) selected by the
backend from normalized oEmbed data, then case-insensitive Open Graph and Twitter text as
applicable. Complete stored normalized `embed_metadata`, structured `meta_tags`, and crawl-local
oEmbed provenance are administrator-only. Raw values remain untrusted: presentation must never
render them as HTML or load raw image/player URLs. `thumbnail_url` and `player_url` remain the only
backend-approved URL projections. RSS response families expose the same contract through an
item-keyed `rss_feed_item_embeds` sidecar.

Raw external URLs are stored in the database; proxying happens at read time, so signing-key rotation
requires no backfill.

## Mentions

- **Validated mentions**: only parse mention syntax at safe token boundaries; do not parse emails, mid-word text, or other invalid mention-like strings
- **Invalid mentions**: invalid or unresolved mention-like text stays as plain text and creates no mention relations

## Admin Detection

At render time via cached user roles (retroactive — demoting an admin changes rendering).

## Native Client Rendering

Swift and .NET clients must render user/content HTML and markdown natively. Do not use `WebView`,
embedded web UI, or an open-web fallback for content parity unless the PR documents a concrete
blocker and links a replacement follow-up.

The approved YouTube/Vimeo embed-player exception is intentionally narrower than content
rendering: a dedicated, ephemeral player may load only backend-authorized
`www.youtube-nocookie.com/embed/…` or `player.vimeo.com/video/…` HTTPS URLs after an explicit Play
action. It is not a generic browser or HTML renderer, permits no injected scripts or bridge, blocks
unexpected top-level navigation, and is destroyed on dismissal.

- Backend/web remains the canonical renderer. Native clients should prefer rendered HTML response
  fields and maps such as `html`, `markdown_to_html`, `body_html`, `content_html`, and `about_html`
  whenever the API provides them.
- After a mutation has committed successfully, any follow-up preview rendering is best-effort. A
  preview failure must preserve the successful write and show the saved content or a fallback; it
  must not report the committed mutation as failed.
- Swift and .NET renderer suites must consume one canonical HTML fixture corpus. Platform-specific
  assertions may differ, but the shared inputs and expected semantics must cover soft breaks,
  nested lists, combined inline styles, tables, unsafe markup and URL schemes, images, absolute and
  relative links, and preformatted code.
- If an API surface only exposes raw markdown today, native clients may pass it as fallback text,
  but new API work should add rendered HTML parity instead of adding client-local markdown dialects.
- Static guardrails:
  `swift-native-no-raw-markdown-text`, `cs-native-no-raw-markdown-authoring`, and
  `xaml-native-no-raw-markdown-label` block new raw markdown/html display or authoring shortcuts.

## RSS Feed Rendering

The posts RSS feed disables image proxying: RSS readers need direct image URLs, not HMAC-signed
proxy URLs. See [HTML And Markdown Rendering Passes](html-markdown-rendering-passes.md) for the
sanitize and render pass budget.

### Safety Invariant

All RSS feed `<description>` content is wrapped in CDATA by the `feed` library, meaning raw HTML is preserved and rendered by RSS readers. Every description must be sanitized before reaching the XML builder.

## Post-authored text boundaries

`MarkdownContent` is the boundary for rich post content. Every call passes `lang`. Null means
the text has no declared or detected language yet, and the component sets `lang=""` and
`dir="auto"`. An empty `lang` marks the language as unknown; omitting the attribute would let the
text inherit the page language. `web-markdown-content-requires-lang` rejects a call that omits `lang`. Reduced
API projections that expose post title or markdown must carry both language fields, and pass the
resolved language to the rich boundary. Native clients consume the same fields from
`api-fixtures/v1` and apply direction at the individual text or HTML leaf, never to an enclosing
row.
