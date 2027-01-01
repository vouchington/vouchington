# Cross-Surface Cursor Pagination

Cursor pagination is required for every database-backed collection exposed by Vouchington. Exemptions
are limited to compile-time/static catalogs and mutation-enforced semantic sets whose hard maximum
cardinality is encoded and tested in backend code. Operationally small tables, current row counts,
and unenforced top-N product expectations are not exemptions.

## Runtime Page Limits

Clients follow `page_info` and opaque cursors even when a configured page is shorter than their
requested limit. See [client coordination](./native-clients.md#rules-for-every-client).

## API And Query Contract

- Forward pagination uses `after`. Bidirectional admin tables may also use `before`.
- Cursors are opaque, validated, unpadded base64url-encoded JSON. Decoding rejects padding and
  the standard base64 alphabet. Callers must not construct or inspect cursor payloads.
- The cursor contains every key in the deterministic keyset order, including a unique ID
  tie-breaker. A continuation predicate uses the same keys and direction as `ORDER BY`.
- List responses use `{ results, page_info, ...pageLocalSidecars }`. `page_info` includes accurate
  `has_next_page`, `start_cursor`, and `end_cursor`; bidirectional responses also expose
  `has_previous_page` through their dedicated page-info type.
- `EMPTY_PAGE_INFO` is legitimate only where the result set is provably empty. An ast-grep rule
  enforces that for `backend/api/v1` routes only, and its `ignores` name the exempt files. Known
  gap: a hand-rolled literal
  `{ has_next_page: false, end_cursor: null, start_cursor: null }` bypasses that rule, so use the
  named export at every provably-empty site.
- Comment permalink ancestors are a reverse path traversal rather than a sortable collection:
  bounded `GET /api/v1/posts/:idOrSlug/ancestors?limit=5` pins the true root, shows at most five
  nearest parent hops plus the target, and uses a one-row rootward sentinel for `has_next_page`.
  Its signed cursor binds the target, root, and continuation boundary. `end_cursor` is the
  shallowest displayed non-root item because `after` walks toward the root; `start_cursor` is the
  deepest. The root is the sole intentional duplicate across pages and sidecars are page-local.
  A request with no paging parameters gets the same default window; there is no unbounded mode.
  `read_posts` option `ancestors` pages the same way over MCP. REST and MCP read a reply when it
  and the thread root pass; no ancestor in between can hide it. A deleted or unmoderated ancestor
  comes back as a placeholder (`placeholder_state`, no text or author) instead of a 404.

Comment descendants page inspected immediate-child heads and attach bounded previews. Each
response orders its returned ids, but continuation is by head rather than by every descendant id.
Unlike a visible-row collection, placeholder filtering may leave a short or empty page with a
cursor: `end_cursor` identifies the last inspected head, not necessarily a returned row. Continue
while `has_next_page` is true. It describes more heads, not complete previews; opening a returned
comment through the same descendants operation reaches replies beyond its preview budget. REST
and MCP share cursor parsing, runtime limit bounds and this ordering contract.

**Known, accepted gap:** The best-effort `end_cursor` can identify the last inspected row even
when it was filtered out as hidden, deleted, blocked or otherwise ineligible. Decoding the opaque
cursor can reveal that such a row exists and its sort key (such as an ID or timestamp), but not its
content.

### Unread RSS and list pages

RSS search, personalized feeds and lists share `entity-relations-work-config.unread_candidate_limit`
(default 1,000, maximum 2,000). An empty page can still carry a continuation when all inspected
candidates were read. Continue with its cursor while `has_next_page` is true. The web reader pauses
after `reader-config.empty_page_limit` consecutive empty pages (default 5, maximum 10) and offers
**Load more**. Only an exhausted cursor commits the empty state.

The same dynamic config controls `inline_page_size` (default 10, maximum 25) and
`compact_page_size` (default 25, maximum 100). Inline pages include full article bodies.
It also controls how the inline reader marks articles read: `read_batch_size` (default 25,
maximum 100), `read_delay_ms` (default 200, maximum 5,000), `scroll_window_ms` (default 800,
maximum 5,000) and `max_jump_percent` (default 150, maximum 500).
The web server reads these settings together from `GET /api/v1/content-limits`. After
the shared cache expires, a fresh page load picks up changes without a restart.

RSS search and lists fetch the viewer's read IDs for the candidate window in bulk. They apply
visibility checks to the surviving rows before returning content. A sparse page continues from
the last raw key inspected. When a matching lookahead exists the cursor stays on the last
returned result so the next unread item remains reachable.

### Semantic RSS Search

Unscoped semantic RSS search pages through a bounded set of approximate vector matches,
with one result per story. When the bounded set contains no further distinct story,
the response has `has_next_page: false` and `end_cursor: null`, even on a short or
empty page. Operators can raise the search budgets in `rss-feed-items-work-config`
to increase recall for a new search.

### Messaging Traversal And Query Plans

- Authorization and visibility constrain the path dataset before its keyset boundary. Replaying an
  otherwise valid cursor on another authorized path only selects a boundary inside that path and
  cannot expose rows from the source path. Clients still reset traversal when the path changes.

## Client Contract

- Every client resets pagination when a filter or sort changes. Page-local entity maps and sidecars
  merge alongside results rather than being discarded after page one.
- Activity feeds ordered by mutable timestamps (for example, conversation inboxes) retain exact
  keyset traversal for older pages and refresh page one on live/focus updates. Refreshed rows merge
  by stable ID and return to recent-activity order, including threads that moved ahead of an older
  cursor. No-gap guarantees apply within a stable ordering snapshot; refresh semantics reconcile
  rows whose ordering key changes during traversal.
