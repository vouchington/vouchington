# Why Vouchington keeps Feedsmith

**2026-12-12.** Keep Feedsmith for RSS, Atom and JSON Feed. The stock
[feed-rs](https://docs.rs/feed-rs/latest/feed_rs/) parser lost fields Vouchington uses and took
longer than Feedsmith on Bun in the large synthetic case below. No custom parser is planned.
The 10 MiB response limit applies before parsing.

## Where large feeds stop

The [RSS adapter](../../../backend/services/crawler-rss/index.mts) passes the response limit to
the [body reader](../../../backend/modules/utils/http-body.mts) before parsing. With the default
limit, the installed `@vouchington/utils` reader accepted a synthetic 10,485,760-byte response
and rejected 10,485,761 bytes with `ResponseBodyTooLargeError`. The
[crawler](../../../backend/services/crawler-utils/index.mts) records this as
`ResponseSizeExceeded`. Check those events separately from `ParseFeedError`.

Raising the limit is a separate decision. The [item cap](../../../backend/services/crawler-rss/clean.mts)
applies after parsing and URL validation. [Fetch](../../../backend/services/rss-feeds/fetch.mts)
persists the parsed document even on an unchanged 200. A 304 can replay it, and
[MCP](../../../backend/mcp/rss-feed-crawl-reads.mts) exposes it. Dropping later entries during
parsing would change both the stored document and the truncation counts. A streaming XML reader
alone still leaves the response buffer and the returned document in memory.

## Feed data used by Vouchington

The crawler passes the response to `@vouchington/rss-parser` after reading the body.
The [charset cases](../../../backend/services/crawler-rss/index.charset.test.mts) cover
UTF-8 JSON Feed despite a stale charset header.

The comparison used `@vouchington/rss-parser` 0.1.0 and `feed-rs` 3.1.0 with default options.

| Input                                                                                                                | Observed Rust output and consequence                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Podcast RSS](../../../backend/services/crawler-rss/fixtures/feed-cleaning/podcast-rss.xml)                          | Episode 42 kept its enclosure but lost the 2,730-second duration and episode artwork.                                                                                                                                |
| [YouTube Atom](../../../backend/services/crawler-rss/fixtures/feed-cleaning/youtube-atom.xml)                        | Thumbnail, description, stars and views survived. The Atom ID remained, but the [video classifier](../../../backend/services/rss-feed-items/media-classify.mts) reads a dedicated YouTube ID.                        |
| RSS item with [podcast chapters](../../../backend/services/rss-feeds/__tests__/fetch.feed-data.test.mts) and no GUID | Chapter URL and type disappeared. The default generated ID differs from Vouchington's resolved-link fallback. The [ID generator](https://docs.rs/feed-rs/latest/feed_rs/parser/struct.Builder.html) is configurable. |
| JSON Feed with both body fields                                                                                      | HTML became content and plain text became summary. Vouchington maps plain text to [description](../../../backend/services/crawler-rss/clean.mts).                                                                    |
| [Encoded RSS content](../../../backend/services/crawler-rss/fixtures/feed-cleaning/rss-with-share.xml)               | Rust retained outer whitespace that Feedsmith trimmed. Compare normalized content before hashing.                                                                                                                    |

## Local comparison

Median wall time in milliseconds on macOS arm64, three warmups and eleven timed parses per
input. Each synthetic RSS 2.0 channel had 100 items with distinct links and GUIDs and a CDATA
description containing `<p>abc</p>` repeated 1,000 or 12,500 times. Both parsers returned 100
items and the expected final description length. The larger input bypassed HTTP deliberately.

| Input bytes | Feedsmith 3.1.0 on Bun 1.3.14 | Feedsmith on Node 26.15.0 | feed-rs 3.1.0 release |
| ----------: | ----------------------------: | ------------------------: | --------------------: |
|   1,012,576 |                          1.08 |                      2.63 |                  1.28 |
|  12,512,576 |                          2.73 |                     22.14 |                 15.87 |

JavaScript received an existing string via `parseFeed`. Rust received UTF-8 bytes via
`feed_rs::parser::parse`. These timings exclude network, hashing, native object conversion and
storage. They describe repeated markup, not production traffic. To evaluate a larger response
budget, measure the whole worker path with representative feeds, including peak memory at
worker concurrency, event-loop delay and the cost of serializing the stored document.
