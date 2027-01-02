# Bookmarks

User bookmark system for saving, following, muting, blocking, and hiding entities. Built on top of entity relations with a Valkey bloom filter optimization for fast existence checks.

## What Are Bookmarks

Bookmarks are entity relations where the subject is a `user` and the predicate has `is_bookmark: true`. They represent personal user actions on entities.

## Mutation Authorization

Bookmark `PUT` requires an active, non-suspended user and checks that the target is visible to that
user through the same read authorization as the target entity's detail route. This includes post
privacy and removal state, community visibility, and blocked URL/hostname visibility. Missing or
invisible targets return `404 Entity not found` so the route does not reveal whether a hidden target
exists.

Bookmark `DELETE` rejects suspended users and is scoped to the authenticated user's relation.
For entity types other than `experience_series`, a user can remove their own bookmark after the
target becomes private, hidden, or removed. Deleting an absent bookmark remains idempotent.

### Experience series

For `GET /api/v1/bookmarks/experience_series/:entityId` and `PUT` or `DELETE`
on the same path with `/:predicate`, pass the ID or slug of a series member post
visible to the caller. The API resolves that post to its series and reads or
updates the caller's relation on the series. Use `follow` or `subscribe` as the
predicate. The `PUT` response gives the member post ID in `object_id`.

`DELETE` returns `404 Entity not found` and leaves the relation in place if the supplied post
does not resolve to a visible member. Use another visible member of the same series when available.

My Followed Posts also lists subscriptions, including series without a readable member.
`GET /api/v1/my/experience-series` pages through the caller's active relationships with
`limit` and `after`. Each result contains a viewer-specific management ID, the earliest
readable member's title (otherwise null), and nullable `followed_at` and `subscribed_at` times.
The ID stays stable when a member disappears. It cannot be used as a post reference.
`DELETE /api/v1/my/experience-series/:id/:predicate` removes only the caller's selected
`follow` or `subscribe` relation and returns 204 even if it is already absent.

### Hide on a comment

`hide` means two things. On a post or RSS item it removes the entity from the viewer's lists. On a
comment it is the signed-in viewer's collapsed state in a thread, stored on the server so it follows
them across devices, and nothing else: a hidden comment is not in `/my/posts/hidden`, the feed hidden
exclusion skips comments, and web lists do not filter on it.

- The descendants walk returns a hidden comment but does not descend through it. The base of the walk
  ignores hide, so `GET /posts/<hidden comment>/descendants` works and is how opening the comment
  loads its replies.
- A comment that is a placeholder (deleted or unmoderated) can still be hidden, as long as a valid
  reply sits below it. The `PUT` authorizes it on the same read state the thread uses.
- Suspended users cannot write it, like every bookmark.
- Signed-out readers keep the old browser-only collapse; there is no server state for them.

## Implicit Unfollow

When a user mutes or blocks an entity, the system automatically removes any active follow on that same entity. This keeps feed intent congruent: if you mute or block something, it should not appear in your feed.

Muting a **user** does not remove the follow. Users may want to stay connected (e.g. appear in each other's follower counts) while suppressing notifications.

## Public Lists

Users follow public lists through the ordinary `user -> follow -> list` bookmark relation. A user
can follow at most 50 lists by default; the runtime cap is adjustable up to 100. A list owner
changing a list to unlisted or private hides it from followers and their list reads. The follow
relation stays active, so the list returns when its owner makes it public again. The list page
advertises `/rss/lists/<id>` only while the list is public; RSS reads use the list's current
visibility and item visibility checks.

## Implicit Vouch

Following a **user** auto-casts a Like (`+1`) for that user, mirroring how Disavow
auto-mutes and auto-unfollows.
This is one-directional: unfollowing does not retract the vouch. The vouch cast is best-effort — a
failure is logged via `onError` and does not fail the follow.

The cast is skipped (the follow still succeeds) when the follower is a platform account
(`isPlatformAccount`: any non-null `account_type`, so official, system and AI agent accounts) or is
not contribution-eligible (`getContributionStatus`, skipping the account-age gate) — see
[Official account permissions](../../requirements/trust-safety/reference-trust-system-official-accounts-and-material-connections.md#official-account-permissions).
The cast deliberately does **not** consume the shared daily contribution quota
(`@services/contribution-gating`): quota throttles the volume of deliberate contribution actions
(posts, votes), and folding an incidental follow side-effect into that shared counter would starve
an active follower's unrelated contributions for the rest of the day.

The cast is throttled per follower on its own budget, separate from the route limits. Sharing the
explicit vouch-vote limiter would let a burst of follows exhaust the budget a user needs to cast an
explicit disavow. When the limit is hit, the cast is skipped and the follow still succeeds.

## Link Vouches

A member vouches for a web address with the `user -> vouch -> url` relation. It is a plain on/off
bookmark with no disavow and no election, so a link shows how many people vouched for it and nothing
else. A vouch for a new address is stored on its canonical URL, and the count covers every variant
of that URL. Removing a vouch removes the member's vouches on all of those variants.

The Vouched links page reads `GET /api/v1/my/url-vouches`. The session identifies the owner.
The query groups by canonical URL and pages by latest active vouch time and URL ID, newest
or oldest first. It filters by title, address and `site:` before applying the limit. Removing a
page clears every variant. Undo adds a vouch to the canonical address through the usual gate.

Adding a vouch passes the contribution gate and uses the daily vote quota, unlike other bookmarks,
because it can list a link publicly in Community. The gate runs before a new address is stored,
since storing one pays for a safety check. Removing a vouch skips the quota. `likes_visibility`
decides who sees that a member vouched.

A vouch can carry a public note. The note is stored under the address the member vouched for, not its
canonical URL, because a later redirect can change the canonical URL and would separate the two.
When two vouched addresses become one page, every list shows the note with the lowest ID, and the next
edit removes the others. Staff can remove a reported note without touching the vouch.
[Web search scopes](search.md#web-search-scopes) lists the links.

## Bloom Filter Optimization

Bookmark existence checks are performance-critical (every feed page checks bookmarks for all displayed entities across multiple relation types). A Valkey bloom filter provides fast negative lookups.

- **Ready keys**: separate Valkey keys signal that the filter is populated, because the bloom filter itself would give false positives for readiness. Unready relations fall back to PostgreSQL independently from ready relations.
- **TTL on the live filter key**: not safety-critical. Reads gate on the filter key existing, so an expired key degrades to the PostgreSQL fallback with zero false negatives. The TTL bounds leaked memory on the shared `noeviction` Valkey instance if a filter stops being refreshed, and a boot-time sweep backstops a process death between the rebuild's rename and the TTL write.
- **Dual-write**: Bloom entries are added on every bookmark, even when reads are disabled, keeping the filter current across flag flips. A failed add unlinks that relation's ready key and asks for a backfill, and a backfill that was running publishes no ready key. A relation written inside a caller's transaction is added after it commits, so that backfill can read it.
- **No per-item deletion support**: Bloom filters cannot remove individual entries. Unbookmarked items remain as false positives until the next rebuild.
- **Deleted on user deletion**: if the delete job is lost, the filter-key TTL still reclaims the memory.
- **Backfill fenced against deletion**: the backfill shares its ordering key with the delete job, which only guarantees the two never run concurrently, not that a backfill enqueued moments before a user deletes their account can't run _after_ the delete job. The backfill therefore checks that the user is active first; for a soft-deleted user it deletes the filter instead of rebuilding, so a stray backfill also cleans up residue left by a lost delete job.

## Bookmark Counts

Bookmark counts are user-scoped metrics: they group the user's active outgoing bookmark relations by entity type and predicate, and count incoming bookmarks for user relations. They do not represent an all-user total for an arbitrary entity.
