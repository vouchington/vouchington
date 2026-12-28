# Signed-out GET profile, 2026-12-28

On [45dcfb94f5][base], 33 of 88 signed-out GET fixtures still ran SQL on a second request.
Together those 33 issued 134 statements cold and 53 warm. Only three warm reads used
the primary. Two checked list visibility and one read payment plans. The other 55
fixtures ran no warm SQL. The [inventory][inventory] exempts 12 more routes from measurement.

All 33 responses declared a public HTTP cache policy in this run. An edge hit skips
the handler entirely. These local tests measured origin work only. Edge misses,
request frequency and production latency were unavailable, so adding the fixtures
together gives equal weight to each route.

## What can be shared

- [#10699][entities] reuses domain, URL and landing-page owner records across four
  handlers. Each saves one warm replica read. A cold URL lookup adds a separate
  hostname read. [#10700][chapters] saves one more warm replica read by reusing
  the episode record.
- The only warm key miss followed a referral-link fixture write. Its invalidation
  marker prevented the cold request from filling the cache. [#10701][budgets]
  clears that fixture marker. This explains the sixth statement removed from the
  combined test counts (53 to 47). Only five come from production code changes.
- The visibility concerns in [#8833][prior] still apply. Reuse the selected entities,
  but check list access, profile sharing, removals and moderation on each origin
  request. Keep the payment catalog on primary. No new cache is needed to eliminate
  SQL from responses already served from memory.
- Application questions, feed embeds and the server user count are candidates for
  further measurement. Check edge miss volume first. Edits and removals need reliable
  invalidation, and callers would need to tolerate a stale count.

## Measurements before the fixes

SQL columns show **primary/replica** pool checkouts. Their sum matched the independent
statement count on every request below. A checkout can serve multiple statements in
other handlers. Valkey columns show **hits/misses** by key across application cache
calls. A batch can touch many keys. A zero pair means no observed key lookups, and
does not measure other Valkey commands such as rate limiting.

| GET                                                                     | Cold SQL  | Warm SQL | Cold Valkey | Warm Valkey | Why SQL remained warm                                                                                   |
| ----------------------------------------------------------------------- | --------- | -------- | ----------- | ----------- | ------------------------------------------------------------------------------------------------------- |
| `/.well-known/webfinger`                                                | 1/1       | 0/1      | 0/1         | 1/0         | Check whether the account still federates.                                                              |
| `/ap/users/:userId`                                                     | 1/2       | 0/2      | 0/1         | 1/0         | Check federation status and read the current actor key.                                                 |
| `/api/v1/communities/:idOrSlug/application-questions`                   | 1/1       | 0/1      | 0/1         | 1/0         | Questions are shared within a public community. Edits need an eviction path.                            |
| `/api/v1/communities/:idOrSlug/list-items/domains`                      | 1/2       | 0/2      | 0/1         | 1/0         | Keep list selection live. Reuse shared hostname rows in [#10699][entities].                             |
| `/api/v1/communities/:idOrSlug/list-items/posts`                        | 4/1       | 0/1      | 0/4         | 4/0         | Refresh eligible item IDs when posts change visibility. Hydrate from cache.                             |
| `/api/v1/communities/:idOrSlug/list-items/rss-feeds`                    | 3/1       | 0/1      | 0/3         | 3/0         | Read current feed membership after edits. Hydrate from cache.                                           |
| `/api/v1/communities/:idOrSlug/list-items/topics`                       | 4/1       | 0/1      | 0/4         | 4/0         | Read current topic membership after edits. Hydrate from cache.                                          |
| `/api/v1/communities/:idOrSlug/list-items/urls`                         | 1/2       | 0/2      | 0/1         | 1/0         | Keep list selection live. Reuse shared URL and hostname rows in [#10699][entities].                     |
| `/api/v1/communities/:idOrSlug/members`                                 | 2/1       | 0/1      | 0/2         | 2/0         | Membership and roster visibility can change together.                                                   |
| `/api/v1/communities/:idOrSlug/pinned-posts`                            | 1/1       | 0/1      | 0/1         | 1/0         | Pins depend on current publication, moderation and deletion state.                                      |
| `/api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType` | 1/1       | 0/1      | 0/1         | 1/0         | The relation page depends on endpoint types, predicate and cursor. Bound key growth before caching.     |
| `/api/v1/lists/:id`                                                     | 2/0       | 1/0      | 0/1         | 1/0         | The list row authorizes access. Keep its visibility check on primary.                                   |
| `/api/v1/lists/:id/items`                                               | 1/1       | 1/1      | 0/0         | 0/0         | Authorize on primary, then read the current item page from the replica.                                 |
| `/api/v1/memberships/plans`                                             | 1/0       | 1/0      | 0/0         | 0/0         | Read the active payment catalog from primary.                                                           |
| `/api/v1/podcast-episodes/:id/chapters`                                 | 0/1       | 0/1      | 0/0         | 0/0         | Reuse the episode row in [#10700][chapters]. The fixture omits the external chapter URL.                |
| `/api/v1/posts/:idOrSlug/ancestors`                                     | 5/2       | 0/2      | 0/8         | 8/0         | Resolve the target and the readable comment chain after removals.                                       |
| `/api/v1/posts/:idOrSlug/images`                                        | 1/2       | 0/2      | 0/2         | 2/0         | Confirm post access before reading current image placements.                                            |
| `/api/v1/posts/:postId/dispute-annotation`                              | 0/1       | 0/1      | 0/0         | 0/0         | Look up the active annotation even when none exists. Staff can withdraw one.                            |
| `/api/v1/rss-feed-items/:id`                                            | 4/1       | 0/1      | 0/4         | 4/0         | Embeds are shared with story hydration. Preserve source edits and removals.                             |
| `/api/v1/search`                                                        | 5/7       | 0/1      | 0/11        | 11/0        | Check which lists are still public instead of replaying the search result.                              |
| `/api/v1/stories/:id`                                                   | 4/5       | 0/4      | 0/5         | 5/0         | Load the story, eligible member IDs, linked posts and embeds. Separate shared data from selection.      |
| `/api/v1/topics/:id/prioritized-referral-links`                         | 0/2       | 0/1      | 0/1         | 0/1         | The official-link fixture blocked its own cache fill. [#10701][budgets] clears its marker.              |
| `/api/v1/topics/:idOrSlug`                                              | 6/1       | 0/1      | 0/6         | 6/0         | Resolve related entities for the current topic. Relationship writes can change the page.                |
| `/api/v1/topics/:idOrSlug/experience-summary`                           | 1/1       | 0/1      | 0/1         | 1/0         | The aggregate depends on eligible experiences and a moving time window.                                 |
| `/api/v1/topics/compare`                                                | 4/2       | 0/2      | 0/8         | 8/0         | Batch relations and experience totals across compared topics. Preserve visibility and the time window.  |
| `/api/v1/users/:idOrSlug`                                               | 9/1       | 0/1      | 0/4         | 4/0         | Check current profile indexability after account changes.                                               |
| `/api/v1/users/:idOrSlug/communities/:listType`                         | 3/2       | 0/2      | 0/3         | 3/0         | Check profile sharing and current community memberships.                                                |
| `/api/v1/users/:idOrSlug/rss-feeds/:listType`                           | 4/2       | 0/2      | 0/5         | 5/0         | Check profile sharing and current feed follows.                                                         |
| `/api/v1/users/:idOrSlug/topics/:listType`                              | 4/2       | 0/2      | 0/4         | 4/0         | Check profile sharing and current topic follows.                                                        |
| `/api/v1/users/:idOrSlug/users/:listType`                               | 2/2       | 0/2      | 0/2         | 2/0         | Check profile sharing and current followed accounts.                                                    |
| `/api/v1/users/:username/landing-page`                                  | 0/4       | 0/4      | 0/0         | 0/0         | Reuse the owner in [#10699][entities]. Keep the default page, visible items and indexability live.      |
| `/api/v1/users/:username/landing-pages/:slug`                           | 0/4       | 0/4      | 0/0         | 0/0         | Reuse the owner in [#10699][entities]. Resolve the requested slug, visible items and indexability live. |
| `/nodeinfo/2.0`                                                         | 0/1       | 0/1      | 0/0         | 0/0         | The server-wide user count can be shared if a bounded stale count is acceptable.                        |
| **Total**                                                               | **76/58** | **3/50** | **0/85**    | **84/1**    | One cold and one warm request per route.                                                                |

## Reproducing the sample

Use the [anonymous route suite][suite] on [45dcfb94f5][base] with the backend test
environment initialized. The [fixture paths][fixtures] select seeded resources.
Some secondary lookups can return no rows, including the dispute annotation.
The chapter sample excludes an external chapter download.

```sh
source .env
pnpm exec vitest run --project backend-platform-stats-cache backend/api/route-statement-budget.test.mts
```

The suite checks exact statement counts. It forces cache misses on the cold request,
waits for fills, then repeats the request with normal lookups. To collect the extra
columns, this run temporarily wrapped each [profiled request][profile] in the
[pool observer][pools] and summed `hits` and `misses` from Valkey `cache:call`
events during that request. No Bloom filter misses occurred in these rows.
Keep the requests serial and exclude seed writes and cache settlement from the sample.
See [#10675][issue] for the investigation and [#10701][budgets] for regression checks.

[base]: https://github.com/vouchington/vouchington/commit/45dcfb94f543a0dbadf92366e6b5e09b7956cac6
[inventory]: https://github.com/vouchington/vouchington/blob/45dcfb94f543a0dbadf92366e6b5e09b7956cac6/backend/api/statement-anonymous.json
[suite]: ../../../backend/api/route-statement-budget.test.mts
[fixtures]: ../../../backend/test-helpers/api/statement-requests.mts
[profile]: ../../../backend/test-helpers/api/request-query-profile.mts
[pools]: ../../../backend/test-helpers/postgres-read-routing.mts
[prior]: https://github.com/vouchington/vouchington/issues/8833
[issue]: https://github.com/vouchington/vouchington/issues/10675
[entities]: https://github.com/vouchington/vouchington/pull/10699
[chapters]: https://github.com/vouchington/vouchington/pull/10700
[budgets]: https://github.com/vouchington/vouchington/pull/10701
