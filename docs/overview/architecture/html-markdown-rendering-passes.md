# HTML And Markdown Rendering Passes

This document records the pass budget for feed item HTML and Rust-backed
markdown rendering. The goal is to keep parsing work proportional to the
security or transformation boundary that requires a DOM/AST.

## Markdown Rendering

Markdown input is parsed once by Comrak. URL safety is handled on the Comrak AST
before rendering. Generated markdown links and images are emitted by the custom
formatter with their final render-time attributes:

- external links receive `rel` and `target`
- unsafe link/image URLs are omitted
- external images are optionally rewritten to an absolute `IMAGE_ORIGIN/sideload/v2/` URL

Non-admin markdown does not reparse the emitted HTML. Admin markdown still needs
one HTML parse because raw admin HTML must be allowlist-sanitized. That sanitizer
also applies link and image render policy during the same traversal, so admin
rendering does not need a second post-processing parse.

```mermaid
flowchart TD
  A[Markdown text] --> B[Comrak parse]
  B --> C[AST URL safety walk]
  C --> D[Custom HTML formatter]
  D --> E{allowHtml?}
  E -- no --> F[Final HTML]
  E -- yes --> G[Admin HTML sanitizer parse]
  G --> H[Allowlist tags and attrs]
  H --> I[Apply link and image policy]
  I --> F
```

## Feed Item HTML

Feed HTML is untrusted. It is never served, and feed items do not store it; the crawl record keeps the
parsed feed. When a crawl finds a new or changed item, its first text field with something to show, in
a fixed order, is converted to Markdown once. The page renders that Markdown like a non-admin post: raw HTML shows as text, unsafe URLs are dropped, and images go through the proxy.

Security rests on the renderer, not on the conversion. The conversion escapes text that looks like
Markdown, so a feed that writes `[a](b)` as text does not get a link.
`backend/services/markdown/rss-feed-items.test.mts` runs both steps together, so a syntax that the
renderer reads and the conversion does not escape fails there.
`backend/services/rss-feed-items/content-markdown.test.mts` fails if the crawler stops escaping.

```mermaid
flowchart TD
  A[Crawled feed item] --> B{Same source hash and other fields as the saved row?}
  B -- yes --> C[Skip]
  B -- no --> D[Convert HTML to escaped Markdown]
  D --> G{Same result as the saved row?}
  G -- yes --> H[(source_sha256 only)]
  G -- no --> E[(data.markdown, data.description, source_sha256)]
  E --> F[Render Markdown on read]
```

Raise `CONVERSION_VERSION` in `backend/services/rss-feed-items/content-markdown.mts` when the
conversion changes. Items still in their feed are then converted again when that feed next
changes, because a crawl does not read the items of an unchanged feed. Older items keep their text.

The outbound posts feed still sanitizes rendered post HTML with Ammonia.

## Related

- [Content Rendering Rules](content-rendering.md)
- [Rust Workspace](https://github.com/jonathanong/vurst)
