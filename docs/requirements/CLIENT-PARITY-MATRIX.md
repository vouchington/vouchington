# Client Parity Matrix

Rendered, functional UI parity across web, Swift, and .NET is tracked in
[client-feature-parity.json](./client-feature-parity.json). That file is the source of truth and a
cross-repo contract with `vouchington/vouchington-clients`; this page explains how to read it.

- A route, endpoint, response type, or navigation catalog entry is not UI evidence. A rendered
  native status needs a real presentation path.
- Every native `full` claim needs an executable behavioral test, or an explicitly declared
  source-audit test. A source audit verifies UI wiring where framework-owned code cannot execute;
  it is not behavioral evidence.
- Native evidence paths are relative to the clients repository, which validates them. Web paths are
  relative to this repository. This repository does not assert that an external checkout has
  tracked files.
- Active gaps are tracked as issues in both repositories and kept in sync, so a `full` summary
  cannot hide a lower-level native mismatch.
- A new or changed REST route, query parameter, or MCP tool parameter needs a parity decision here
  before it ships. The producer lands first; client work is a dependent issue in the clients
  repository.
- Lifecycle parity is executable through the scenario ids in
  [`api-fixtures/v1/lifecycle-scenarios.json`](../../api-fixtures/v1/lifecycle-scenarios.json).

See also: [Native Client Strategy](../overview/architecture/native-clients.md),
[Client Intent Parity](./navigation/CLIENT-INTENT-PARITY.md), and
[Native Parity Interactions](../checklists/native-parity-interactions.md).

## Staff two-factor sign-in

The current-user response sets `staff_mfa_required` when the account is an administrator or site
moderator but the session has no verified second factor. The API leaves that role out of `roles`.
Web shows a banner on app-shell pages, not standalone profile pages, that links to sign-in settings.
Removing the last factor of either role fails with `STAFF_MFA_REQUIRED`, which replaces `ADMINISTRATOR_MFA_REQUIRED`. Swift and .NET
read the field, show the banner above the app's screens with a link to sign-in settings, and use the
`shared.signInMethodRemoval.staffMfa` copy ([vouchington-clients#1044](https://github.com/vouchington/vouchington-clients/pull/1044)). Neither
app can add a passkey or authenticator app, so a person with neither has to add one on the web
([vouchington-clients#1045](https://github.com/vouchington/vouchington-clients/issues/1045)).

## Rejected passkey at the second sign-in step

`POST /api/v1/auth/mfa/passkeys/authentication/verification` answers an unknown, foreign or failing
passkey with the same HTTP 401 and `PASSKEY_VERIFICATION_FAILED`; an unknown or foreign one
previously got 400. Its other 401 responses, such as an expired login attempt, have no code. Web
matches the code and says to try again. Swift and .NET handling of this code is pending
(`pending: true`).

## Community modmail names

Web uses `community_name`, `subject_username`, `subject_deleted`,
`assigned_moderator_username` and `assigned_moderator_deleted` from modmail thread
responses. A missing username alone does not mean the account was deleted. Active
accounts without usernames link by ID. Deleted accounts have no profile link.

Swift and .NET decode all five fields and name both people in the inbox and thread header.
Active accounts link to their profile by username or ID, and deleted accounts have no link.

## Names in place of account IDs

Swift and .NET name people in feed rows, post and comment authors and referral links instead of
showing account IDs ([vouchington-clients#1031](https://github.com/vouchington/vouchington-clients/pull/1031)). .NET also
shows who shared a feed row
([vouchington-clients#1073](https://github.com/vouchington/vouchington-clients/pull/1073)).

## Dynamic config edits

Web sends the visible baseline for each edited field in `expected` alongside `config` on
`PATCH /api/v1/dynamic-config/namespaces/:namespace`. HTTP 409 with
`DYNAMIC_CONFIG_CONFLICT` returns `current` for all compared fields, including validator
dependencies. Reload replaces the conflict snapshot and keeps drafts alongside the new baseline.
HTTP 500 with `DYNAMIC_CONFIG_SAVED_NOT_APPLIED` means the setting and its history entry are saved,
but the servers do not use the new value yet. Web warns the admin and reads the namespace again,
which retries the update. Swift and .NET do the same, and do not send the save again
([vouchington-clients#1080](https://github.com/vouchington/vouchington-clients/pull/1080)).
Swift and .NET send `expected` for the saved field. A refused draft stays until its conflict is
resolved. A conflict shows the saved field's current value and every related setting the server
returned ([vouchington-clients#999](https://github.com/vouchington/vouchington-clients/pull/999)).
Both apps use the web's texts for the conflict, the stored value and the missing history entry
([vouchington-clients#981](https://github.com/vouchington/vouchington-clients/pull/981)).
The MCP update tool and embedding calibration remain unconditional.

## Batched analytics events

Web sends RSS feed, RSS item and landing page views and landing page clicks to
`POST /api/v1/events`. Swift and .NET adoption of the `events` batch, the
`page_view` and `click` variants and the `accepted` and `rejected` counts is
pending (`pending: true` for both). The four individual beacon routes are removed.

## Topic list destinations

Topic entries in topic search, trending, recommendations, comparison, community lists,
fediverse instance lists, user topic collections and linked top hashtags include
`default_subpage`. Web links directly to that tab unless a caller requests a specific tab.
Swift (`pending: true`) and .NET (`pending: true`) still need
to consume the field for list navigation.

## Playable Videos lists

For `GET /api/v1/rss-feed-items` and `GET /api/v1/feeds/rss_feed_items/:feed_type`,
`media_type=video` alone requires an authorized YouTube, Vimeo or PeerTube player or
an approved `mp4_url`. The server applies this before pagination. Mixed lists keep
outbound cards. Web, Swift and .NET use the returned cursor. Swift and .NET send
`media_type=video`, keep every returned item without filtering it, and offer playback only for an
authorized player or approved `mp4_url`
([vouchington-clients#948](https://github.com/vouchington/vouchington-clients/pull/948)).
Evidence: `swift-clients/ui/Tests/VouchaUITests/VideoFeedPlaybackTests.swift` and
`dotnet-clients/tests/Voucha.Client.Core.Tests/NewsFeeds/NewsFeedsViewModelVideoFeedTests.cs`.
These tests use canned responses. Neither app was run by hand or against a live API.

## Direct MP4 playback

The API includes `mp4_url` only for `video/mp4` enclosures from approved hosts.
Web prefers an authorized embed, then offers click-to-play MP4 video. If playback fails,
the card falls back to the outbound link. Swift and .NET do the same for approved PeerTube
players and `mp4_url`, and no longer build a video player from an enclosure URL
([vouchington-clients#948](https://github.com/vouchington/vouchington-clients/pull/948)).
Evidence: `swift-clients/ui/Sources/VouchaDesignSystem/DirectVideoPlayer.swift`,
`swift-clients/ui/Tests/VouchaUITests/ProviderEmbedPreviewTests.swift`,
`swift-clients/ui/Tests/VouchaUITests/DirectVideoSessionTests.swift`,
`dotnet-clients/src/Voucha.Client.App/Pages/EmbedPlayerPage.cs` and
`dotnet-clients/tests/Voucha.Client.Core.Tests/Content/UrlEmbedPlaybackTests.cs`.
Neither app has played a real video. Non-blocking follow-ups are in
[vouchington-clients#954](https://github.com/vouchington/vouchington-clients/issues/954): on .NET a
failed video offers Play again after going back, and on Swift Play does nothing after a video ends
and a podcast that is still loading can start under a video.

## Community rule actions

Each rule has its own `automod_action`, and `can_edit_text` says whether the viewer may change its
text. The community setting and endpoint are gone. Recent actions show the applied action, and
analytics counts flags by source. Web uses the rule editor.
Swift and .NET show each rule's action, set it on create and edit, and leave the text out of an edit
when `can_edit_text` is false
([vouchington-clients#987](https://github.com/vouchington/vouchington-clients/pull/987)). Both show
the action on recent actions.
Swift and .NET run a rule simulation, show a summary with the rule's action and list the posts that
would be flagged ([vouchington-clients#1021](https://github.com/vouchington/vouchington-clients/pull/1021)).
When a moderator clears a rule's text and changes its action, both apps refuse the save with
"Prompt is required" ([vouchington-clients#1038](https://github.com/vouchington/vouchington-clients/pull/1038)).

The `review_queue` action is now `hold`: the post returns to the approval queue and is hidden until a
moderator decides. The `automod_flag` queue source, the flag dismissal endpoint and the
`dismiss_automod_flag` MCP option are removed. Swift and .NET let moderators choose Hold, show which
waiting posts automod holds and the rule, label the `hold` moderator action type, and accept only
`label_only` feedback on a `held` recent action
([vouchington-clients#1011](https://github.com/vouchington/vouchington-clients/pull/1011)). .NET
moderators pick a waiting post by title to approve or reject it. Swift moderators approve or reject
it on its row in the pending posts list ([vouchington-clients#1016](https://github.com/vouchington/vouchington-clients/pull/1016)).

Approving a community post now names the version the moderator saw: `PATCH
/api/v1/communities/:idOrSlug/posts/:postId` with `status: approved` requires `review_version`, and
MCP `moderate_post` takes the same field. Pending posts and moderation queue entries return it. It
is opaque and covers the post's moderated content and, for a link post, its link. A post that
changed since then answers 409 `COMMUNITY_POST_CONTENT_CHANGED`; web reloads the queue and asks the
moderator to look again. Approving or rejecting a post that was already decided answers 409, and web
reloads the queue. The web queue card shows a link post's destination. A recent-action reinstate
that applied nothing (`applied_action: false`) says so. Swift and .NET send `review_version`, say when
the post changed, read the list again after a 409 and show a waiting link post's destination
([vouchington-clients#1052](https://github.com/vouchington/vouchington-clients/pull/1052)). Swift also says
when a reinstate applied nothing. .NET has no reinstate action yet. The manifest claims that copy for
both apps as pending (`pending: true`,
[vouchington-clients#1072](https://github.com/vouchington/vouchington-clients/issues/1072)).
A 409 on this route without `COMMUNITY_POST_CONTENT_CHANGED` means the post's status had already
changed. Both apps then say that the status has already changed
([vouchington-clients#1063](https://github.com/vouchington/vouchington-clients/pull/1063)).

Moderation queue entries also carry `link_url`: the destination of a waiting link post, read with
`review_version`, and `null` for every other entry. Swift and .NET read the destination from here
([vouchington-clients#1080](https://github.com/vouchington/vouchington-clients/pull/1080)).

When platform staff reject a post, the text they type is sent as `private_note`, which the author
does not see. Web, Swift and .NET label the field that way for staff
([vouchington-clients#1080](https://github.com/vouchington/vouchington-clients/pull/1080)). .NET shows it
as a separate box, because its general reason box also serves warnings.

A rule can also `approve`. It settles only posts waiting for approval, which are now classified
when submitted and edited. Recent actions gain `current_state: approved`, `automod_action: approve`
and `rule_text`, and an approved action accepts only `label_only` feedback. Swift and .NET
offer Approve in the rule picker, and show that automod approved a post and under which rule
([vouchington-clients#1076](https://github.com/vouchington/vouchington-clients/pull/1076)).

`is_flagged` marks a problem. It is `false` for an Approve rule match on
`GET /api/v1/communities/:idOrSlug/posts/:postId/moderation-results` and in the staff moderation
results returned with posts, and automod analytics leave those matches out. Automod recent actions
are unchanged. No field was added or removed, so Swift and .NET need no new parsing.

## Automod and RSS filters

Automod recent actions use `post_type` (including `comment`) on REST and MCP
`list_automod_actions`. Swift already sends `post_type`. The .NET endpoint omits this filter.
MCP `read_rss_feed_item(list)` accepts a single feed reference as `rss_feed_id` and multiple
references as `rss_feeds`. Swift and .NET consume the tool results without constructing these
arguments. Neither client needs a change for the removed aliases.

## Post title length

Creating or editing a post with a title over 255 Unicode code points returns HTTP 422
with `POST_TITLE_TOO_LONG`. Web shows the localized title limit before submission and on
this response. Swift and .NET handling of the code and copy is pending (`pending: true`).

## Community list counts

Swift (`pending: true`) and .NET (`pending: true`) should use `counts_are_minimum` on
`GET /api/v1/communities/:idOrSlug/list-items/counts` to show a plus for positive signed-in
counts. Use the public totals for tabs even when the viewer can see more or fewer rows.

## Public communities only

`GET /api/v1/communities?visibility=public` leaves out the private communities a member could
otherwise see. It is web-only: the cards on `/explore/communities` use it, and the apps have no such
page. The MCP community search has no such parameter.

## Community classifier slots

Moderators can GET, PUT and DELETE `/api/v1/communities/:idOrSlug/classifier-slot`. PUT spends a
slot or moves one from `from_community_slug`. Paused allocations count toward `used`.
At capacity a new claim returns HTTP 409 with `CLASSIFIER_SLOT_LIMIT_REACHED` and preserves
all allocations. Reclaiming your own paused slot at capacity without a move returns HTTP 409
with `CLASSIFIER_SLOT_PAUSED`. Web explains that you already own the slot and can free enough slots
or upgrade. Swift and .NET handling of this code and copy is pending (`pending: true`).
DELETE releases the viewer’s slot. Archiving a community or losing moderator access releases
the sponsor’s slot automatically. Restoring access requires a new claim, except when a
claim overlapped the archive or access loss: its row can remain until a later claim needs its room,
and the slot is active again once access returns or the community is unarchived. Clients must read
`classifier_slot` rather than assume the slot is gone. Only active slots appear in `move_sources`. The
`classifier_slot` response is null while moderator evals are off. Otherwise it reports `active`,
`owned`, `limit`, `used`, `can_claim`, `can_move`, `can_release`, `blocked_reason` and
`move_sources` (community slug and name). Web shows the controls in moderation settings.
Swift and .NET adoption is pending (`pending: true`). Released clients keep their existing
moderation settings and do not call these endpoints.

## Community eval quotas

Moderator runs require an active classifier slot (`EVAL_SLOT_REQUIRED`). On
`EVAL_QUOTA_EXHAUSTED`, show the case or community limit and the option to use a personal API key.
Swift and .NET adoption is pending (`pending: true`) until the run controls ship.

## Topic relation previews

Web reads the first page for each topic aside from `GET /api/v1/topics/:idOrSlug/relation-previews`.
Each section has its own page information, elections and viewer votes. Continue a section with its
cursor on the entity relations endpoint using `sort=best&positiveNetVoteScore=true`. Only RSS feeds
include the publisher type section. Swift and .NET adoption is pending (`pending: true`).

## Topic hierarchy

Swift and .NET adoption is pending for both directions of `GET /api/v1/topics/:idOrSlug`
and MCP `read_topic(details)`. Released clients keep reading the first `topic_parents` and
`topic_children` arrays. Web types and fixtures include the additive fields. Display each
`_total_count` and follow the corresponding `_page_info.end_cursor` while `has_next_page`
is true, passing `parents_after` or `children_after` independently. MCP omits the `topic_`
prefix and also accepts `parents_limit` and `children_limit`.

## Experience series

Web can create a follow-up using `follow_up_to_post_id` and shows the latest five members on
search, feed, and community cards and up to five earlier and five later members on an experience page. MCP accepts
the same follow-up input. Saving an experience uses the existing bookmark write on all clients.
The server applies series notification eligibility using the existing subscription delivery type.
Swift and .NET receive the same series previews and neighbors as web. Native series composition
and navigation remain pending.

Web lists series follows and subscriptions on My Followed Posts through
`GET /api/v1/my/experience-series` and removes either through
`DELETE /api/v1/my/experience-series/:id/:predicate`. Swift and .NET adoption of both
routes and the management controls is pending. Existing bookmark requests stay unchanged.

Series member projections (`experience_series_preview`, `experience_series_neighbors`, and
`series_preview`) and the management list carry `declared_language` and
`lingua_rs_detected_language` beside each member title. Web marks the title with that language;
Swift and .NET adoption is pending.

## Review experience links

The post create and edit contracts accept optional `review_experience_ids` for reviews. Omitting
the field preserves saved links on edit. An empty list clears the links the author can edit for
the selected anonymity. `/api/v1/content-limits` returns the configured
`review_experience_links_max_items`, which defaults to 20 direct links per review. Post detail returns an
optional `review_linked_experiences` list with the ID and title of each linked experience the
viewer can read. Each linked experience must belong to the review author and match its anonymity.
The review shows the latest five visible members of a linked series at page load. Readers can
continue through the series using the experience pages.
Authors editing a review can use the optional `review_other_anonymity_experiences` list to
restore or remove previously saved links when switching anonymity. The author-only
`review_saved_experience_link_count` includes preserved links so the picker can reserve space for them.
Released clients can continue to create, edit, and read reviews with the existing fields.
Swift and .NET adoption is dependent client work (`pending: true`).

## Community restriction history

Community restriction lists separate active and past history, with active as the default and an
independent newest-first cursor for each tab. REST and MCP use the same status values and cursor
shape. Web offers both tabs and continues each page without combining their cursors.
Swift and .NET offer both tabs, keep a cursor for each and offer lifting on the active tab only
([vouchington-clients#977](https://github.com/vouchington/vouchington-clients/pull/977)).
Evidence: `swift-clients/ui/Sources/VouchaFeatures/Communities/CommunityRestrictionStatusPicker.swift`,
`swift-clients/ui/Tests/VouchaUITests/CommunityRestrictionStatusTests.swift`,
`dotnet-clients/src/Voucha.Client.App/Pages/CommunitySectionPage.Restrictions.cs` and
`dotnet-clients/tests/Voucha.Client.Core.Tests/Communities/CommunityRestrictionStatusTests.cs`.
Neither app was run by hand or against a live API. The web texts for past row statuses are still
pending (`pending: true`): both apps show their API key text for an expired restriction, Swift uses
its own text for a lifted one, and .NET shows the raw `lifted` value.

## Post-list continuation

Post search and community post lists page with opaque `page_info` cursors. Clients append the
returned order and stop when `has_next_page` is false. A cursor is valid only for the same sort and
the same `time_range` choice, including the difference between omitting the range and sending
`all`. A cursor from another sort or range is rejected. Swift and .NET continuation and ordering
adoption is tracked in
[vouchington-clients#567](https://github.com/vouchington/vouchington-clients/issues/567), a dependent
follow-up that does not gate the producer change.

## Top hashtag continuation

`GET /api/v1/topics/top-hashtags` can return a short or empty page with `has_next_page: true`
when it reaches its inspected-row limit. A page that stops at this limit continues from the
last inspected rank. When there is a matching lookahead, the cursor stays at the last returned
match. The cursor remains opaque and uses the same query and mapping scope.

Web, Swift, and .NET already offer Load More from the continuation flag and pass `end_cursor`
back independently of result count. This uses the existing response fields and makes no new
native UI parity claim.

## Shared API contract adoption

The moderation-results read returns keyset-paged summaries and platform status. Native views that
show the moderation result count must follow every page before computing that count. This changes
the shared response contract without adding a native UI parity claim; clients adopted it in
[vouchington-clients#571](https://github.com/vouchington/vouchington-clients/issues/571).

| Behavior                                                                                                                                                                                                                                            | Web                                              | Swift                                                                                                                                               | .NET                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read every page of community moderation summaries before showing a result count                                                                                                                                                                     | No runtime consumer; shared contracts updated    | Pending [#571](https://github.com/vouchington/vouchington-clients/issues/571)                                                                       | Pending [#571](https://github.com/vouchington/vouchington-clients/issues/571)                                                                       |
| Show the field-level copy for `STRUCTURED_DATA_FIELD_REQUIRED` and `STRUCTURED_DATA_INVALID` (422 with a `field` property) when an experience is rejected                                                                                           | Full                                             | Full for the six claimed `shared.experienceForm.*` texts ([vouchington-clients#1116](https://github.com/vouchington/vouchington-clients/pull/1116)) | Full for the six claimed `shared.experienceForm.*` texts ([vouchington-clients#1116](https://github.com/vouchington/vouchington-clients/pull/1116)) |
| Render Turnstile fallback with its operation action and configured web origin                                                                                                                                                                       | Full                                             | Pending client adoption                                                                                                                             | Pending client adoption                                                                                                                             |
| Show `bluesky_account` from `GET /api/v1/users/:idOrSlug` on profiles, and offer "Share on Bluesky" for approved posts everyone can see                                                                                                             | Full                                             | Pending client adoption (`pending: true`)                                                                                                           | Pending client adoption (`pending: true`)                                                                                                           |
| Offer the `is_fediverse_federation_enabled` opt-in in settings with the `@username@domain` address; a server's `integration_status` is `allowed` or `blocked`                                                                                       | Full                                             | Pending client adoption (`pending: true`)                                                                                                           | Pending client adoption (`pending: true`)                                                                                                           |
| Complete a server-directed bot challenge and retry the pending mutation once                                                                                                                                                                        | Full                                             | Pending client adoption                                                                                                                             | Pending client adoption                                                                                                                             |
| Read image, claimant-target and follower-recipient caps from `GET /api/v1/content-limits`                                                                                                                                                           | Full                                             | Pending client adoption                                                                                                                             | Pending client adoption                                                                                                                             |
| Disable email code resend for the `resend_after_seconds` returned by login and re-auth code requests, and for `Retry-After` on a 429; on the 429 code `email_code_recently_sent`, continue to the code input because a code is already in the inbox | Full                                             | Full                                                                                                                                                | Full                                                                                                                                                |
| Render the "View plans" CTA on gated contribution screens from the additive `can_upgrade` boolean in `GET /api/v1/my/contribution-status` instead of deriving it from tier                                                                          | Full                                             | Pending client adoption                                                                                                                             | Pending client adoption                                                                                                                             |
| Read `retry_after_seconds` (plus `Retry-After`) and `can_upgrade` from 429 `CONTRIBUTION_QUOTA_EXCEEDED` responses across windowed, daily-only, and action/submission quota paths (REST and MCP `retryAfterSeconds` / `canUpgrade`)                 | Full                                             | Pending client adoption                                                                                                                             | Pending client adoption                                                                                                                             |
| Reuse an unused fresh-authentication proof for the `proof_ttl_seconds` that `GET /api/v1/auth/re-auth/methods` reports, instead of prompting again                                                                                                  | Full                                             | Pending client adoption (`pending: true`)                                                                                                           | Pending client adoption (`pending: true`)                                                                                                           |
| Show the retry time from 429 `POSTING_COOLDOWN` (`retry_after_seconds` and `Retry-After`; MCP `retryAfterSeconds`) when a submission or an edit that adds a topic is blocked                                                                        | Full                                             | Pending client adoption (generic error fallback)                                                                                                    | Pending client adoption (generic error fallback)                                                                                                    |
| Poll landing-page analytics while `status` is `pending` (bounded backoff), then render the `ready` result                                                                                                                                           | Full                                             | Full, except Swift inline admin rows, which do not poll                                                                                             | Full                                                                                                                                                |
| Handle 409 `POST_WRITE_SERIALIZATION_CONFLICT` as a retryable post write; MCP returns `retryable: true`                                                                                                                                             | Pending client adoption (generic error fallback) | Pending client adoption (generic error fallback)                                                                                                    | Pending client adoption (generic error fallback)                                                                                                    |
| Replace an edited review’s ratings in one transaction via `PUT /posts/:idOrSlug/ratings`                                                                                                                                                            | Full                                             | Pending client adoption (existing rating operations)                                                                                                | Pending client adoption (existing rating operations)                                                                                                |

The moderation-results read has no matching MCP tool. Browser challenge context is described below.

## Moderation exposure count

`GET /api/v1/moderation/exposure` and `POST /api/v1/moderation/reveals` return a capped distinct
reveal count: `count` never exceeds the display cap and `count_capped` is true when more reveals
exist. The cap is never below the break threshold, so `in_cooldown` and `cooldown_ends_at` stay
exact. Clients render "N+" from translation catalog copy, never from API text. Neither route has a
matching MCP tool. Native adoption is the dependent follow-up
[vouchington-clients#737](https://github.com/vouchington/vouchington-clients/issues/737) and does not
gate the producer change.

Web: Full. Swift and .NET: Pending
[vouchington-clients#737](https://github.com/vouchington/vouchington-clients/issues/737) (show the capped
reveal count as "N+" in the break prompt).

## Input capacity errors

Admission limits protect complete reads without silently truncating an account's credentials,
post categories, or financial records. REST and MCP return the same structured rejection codes.
Clients explain which input needs removing or reducing, using translated copy rather than the
server's diagnostic message. External Stripe refund receipts remain complete; only refunds
issued through Vouchington consume its local issuance allowance.

Swift and .NET adoption for account, post, and refund admission errors is
tracked in [vouchington-clients#683](https://github.com/vouchington/vouchington-clients/issues/683).
This producer change makes no new native UI parity claim.

## Stuck administrator refunds

`POST /api/v1/memberships/refund-operations/:operationId/resolution` closes a failing refund. It is
an administrator operation with no screen on any client and no MCP tool, so it makes no parity claim.
Replaying a closed refund request answers 409 `MEMBERSHIP_REFUND_CLOSED`; web drops the stored
attempt, and native refund forms are pending the same handling.

## Staff membership grants

Released Swift decodes `MembershipGrantResponse.queued` as a required `Bool`, so the 201
response keeps `queued: false` even though grants are no longer queued.

Swift and .NET adoption is pending for grant conflicts (409). Use `details.kind` to select
`shared.membershipGrantPaidConflict` for `paid_subscription` or `shared.membershipGrantStaffConflict`
for `staff_grant`, which also includes `details.grant_id`. Keep the generic conflict message
for other kinds. On revoke, `MEMBERSHIP_GRANT_BUSY` (409) means the administrator can retry.

## Shared image placement capacity

An image may be attached to posts and profile, topic, or community surfaces. If the API rejects a
new attachment with `IMAGE_PLACEMENT_LIMIT_REACHED`, clients should explain that removing another
use of the image frees capacity while preserving existing attachments. Web handles the response
for post creation and updates, profile images, and topic images. Swift and .NET adoption across
their supported image attachment flows is tracked in
[vouchington-clients#559](https://github.com/vouchington/vouchington-clients/issues/559); native
handling remains partial until those flows and their behavioral evidence are complete.

## Profile search indexability

`GET /api/v1/users/:idOrSlug` returns `is_search_indexable`, which is `false` for a suspended
account or one without a username. The profile stays reachable. Web marks it `noindex`. Swift and
.NET adoption of the response model field is pending (`pending: true`).

`GET /api/v1/users/:username/landing-page` and `GET /api/v1/users/:username/landing-pages/:slug` return
the same field, which is `false` for a suspended owner or a page with no public items. Swift and .NET
adoption is pending (`pending: true`).

## Profile counts

`GET /api/v1/users/:idOrSlug` returns `user_metrics.count` (reviews, discussions, comments, users
following and followers, topics following, RSS feeds following, and communities joined). Reviews,
discussions, comments and community memberships count public activity. Following, followers,
followed topics and RSS feeds retain their audience restrictions and are exact up to the cap
(1,000 by default, `profile-count-config`).
Swift (`pending: true`) and .NET (`pending: true`) should use `user_metrics.counts_are_minimum`
to show positive public counts with a plus for signed-in viewers, including the owner. Preserve
collection privacy and leave private counts unchanged.
`user_metrics.lists_visible` says whether this viewer may open each audience-restricted list
(following, followers, followed topics, followed sources, communities). Web hides a profile tab when
none of its lists are visible, and opens Friends on followers when only following is hidden. Swift
(`pending: true`) and .NET (`pending: true`) should hide the same entries. The list endpoints still
answer 404 to a viewer outside the audience.

`user_metrics.count_capped` carries one boolean per count key: `true` means the real total is larger
and the number holds the cap. Clients show a capped count as a compact number with a plus sign (web
shows "1K+") and must not add or compare capped numbers as totals. Web profile tabs and the profile
header render this for the author, a stranger, and an anonymous viewer. Swift and .NET must add
`count_capped` to their response models and fixtures and render capped counts the same way; that
native work is a vouchington-clients follow-up and does not gate this producer change. MCP has no
user-metrics tool, so the change adds no MCP surface.

`topic_metrics.count` uses that same cap for discussions, reviews, experiences, news, and latest.
`topic_metrics.count_capped` uses the same boolean-per-key shape. Markdown topic listings print a
trailing plus when a shown count is capped. Swift and .NET render it the same way as profile counts;
that native work does not gate this producer change.

Topic detail, comparison and list responses expose a top-level `counts_are_minimum` flag.
Swift (`pending: true`) and .NET (`pending: true`) should show positive public topic counts
with a trailing plus when signed in (`12+`) or when the public count is capped. Zero keeps its
existing presentation. Use public counts for default tabs and tab visibility even when the
viewer can see more or fewer posts. A visible tab may load an empty list.

Feed clients must continue through short or empty pages when
`has_next_page` is true, using the supplied opaque cursor. Hot feeds use the same immutable
rank as post search, including future-dated posts. Equal ranks order by post identity, then by
that post's delivery identity, so direct and shared deliveries of one post stay together. Clients
preserve the returned order and treat the continuation as opaque; the cursor's decision instant
anchors the time window. Ranked feeds may return a short page within a narrow time range because
old posts can still qualify through recent shares; clients continue until the continuation flag
is false.

The owner and administrators also get `user_metrics.private_count` (saved, hidden, blocked, muted,
viewed and similar), read to the same cap. `user_metrics.private_count_capped` carries one boolean
per `private_count` key with the same meaning as `count_capped`. The earlier `user_metrics.bookmarks`,
`user_metrics.bookmarkers` and `user_metrics.bookmarks__updated_at` fields are removed: they repeated
`count.topics_following`, `count.users_following`, `count.users_followers` and
`private_count.posts_following`. Swift and .NET drop those fields from their models and fixtures.

## Joined communities post feed

`GET /api/v1/feeds/posts/:feed_type` and MCP `read_feed(posts)` accept `follow_communities`: approved
posts from the communities the viewer has joined, without shares. The `community` parameter is ignored,
as it is for `follow_users`. Pages may be short or empty while `has_next_page` is true. `any` lists the same community posts among
everything else the viewer follows, in the requested order. Web shows the feed at
`/feed/posts/communities` and labels the `follow_users` feeds "People" instead of "Friends". Referral
links keep "Mutual Friends". Swift and .NET have both adopted the Communities feed
([vouchington-clients#1084](https://github.com/vouchington/vouchington-clients/pull/1084)): a switcher
offers Following, People, Topics and Communities, and `/feed/posts/communities` opens the feed. They
follow `has_next_page` through at most five empty pages in a row, then offer "Load more".

## Feed nudge signals

`GET /api/v1/my/nudge-signals` returns `nudge_signals` with `has_posted`, `follows_users` and
`follows_topics` as booleans for the signed-in user. Web reads it to decide whether to show the
"Create your first post", "Find people" and "Follow topics" sidebar cards, instead of reading the
viewer's whole profile. `has_posted` counts any non-deleted review, discussion or comment,
community posts included. The endpoint is web-only: Swift and .NET show no such cards and need no
change. MCP has no nudge tool, so the change adds no MCP surface.

## Referral-link reads

REST and the no-topic mode of `get_referral_links` share one list. A `user_id` for someone else
returns that person's active links and the public fields. The signed-in caller's own `user_id`
also returns deactivated links and the private management fields. Administrators use that same
public read for someone else. The same tool keeps prioritized topic reads when a topic is supplied.
Web user pages show the rows as summaries that open the referral program page. Swift and .NET do
not show that tab yet; [clients #585](https://github.com/vouchington/vouchington-clients/issues/585)
tracks it and does not block this change. The clients-owned MCP facts inventory follows the
consolidated catalog under
[clients #398](https://github.com/vouchington/vouchington-clients/issues/398).

The personalized referral-link feed keeps its existing `page_info` contract across REST and MCP.
When its bounded walk returns a short or empty page with `has_next_page: true`, clients continue
with `end_cursor` regardless of the number of visible results. The web feed follows that contract;
the referral-links feature row above covers management UI and makes no native feed-pagination
claim.

## Stripe Checkout returns

Web calls `POST /api/v1/my/checkout-confirmation` on a successful Stripe return with
`session_id` and a `flow` of `membership` or `identity`. It shows the confirmed membership
or reads the stored verification status. A failed request keeps the return parameters
so a reload can retry. Continue uses `POST /api/v1/my/identity-verification/session-url`
to create or resume the pending document session.

Swift and .NET adoption of both routes is **pending**. Native parity requires each client
to demonstrate both payment returns, pending and retry behavior, and session resumption.

## Membership verification outcomes

The billing feature's verification-outcomes row in `client-feature-parity.json` tracks native adoption.
Web, Swift, and .NET omit `next_processing_at` from their response models and fixture expectations,
poll pending verifications with client-side backoff, and accept the `provider_unavailable` reason for
rejected verifications.

REST membership overview and verification reads expose domain outcomes. Queue retry timing is internal;
clients must not infer a retry deadline from a pending verification. The producer contract lands before
the dependent native model and fixture changes. This adds no native UI parity claim.

## Membership history pagination

The administrator membership-history read returns `results` and `page_info`, with an owner-scoped
cursor for older changes. Web, Swift, and .NET have no consumers of this administrative endpoint;
no dependent native work or new UI parity claim is required.

## Stripe purchase collision reviews

The administrator collision-review read returns `results` and `page_info`. Disposition removes the
review; an amount records the reversal case from the lineage's stored price and currency. The same
transaction records a moderator action for the staff actor. The deleted review id and the
disposition code (`dismissed` or `reversal_case_created`) stay in that action's metadata. When a
case is created, its id is the action's foreign key, because the case row remains.
Web,
Swift, and .NET have no consumers of this administrative endpoint, and no staff membership MCP tool
exists for it. The vouchington-clients screen is a follow-up. This adds no native UI parity claim.

## Referral validation management

Program-scoped validation management is a web administration surface. Its list uses
creation-order keyset pages, and its detail view reads a single program/validation binding.
Swift and .NET have no corresponding management surface in the parity matrix, so these
administrative reads add no native UI parity claim. Public referral-program topic reads
remain part of the existing referral-program client feature.

## Notification mark-all continuation

REST and MCP mark one bounded page, return the immediate `marked_read` count and `has_more`, and
continue the older backlog in background jobs. The web notification page avoids presenting every
loaded row as read while work remains; it refreshes one page and the unread summary on request or
when the tab regains focus or becomes visible. Swift and .NET invoke the endpoint as a mutation without consuming its
result and optimistically present read state. Background continuation usually completes their
mark-all intent, but a lost or terminally failed job leaves unread rows; another mark-all request
resumes them. Their current clients do not automatically retry that case.

## Notification unread count

`GET /api/v1/my/notifications/unread`, MCP `read_my_notifications` (option `unread`) and web push
limit `unread_count` to `notifications-work-config.unread_count_cap`. Larger backlogs set
`unread_count_capped`. Web shows `N+` and announces “N or more unread” for capped counts.
Web uses `poll_interval_seconds` to refresh the visible badge. Swift and .NET adoption of the cap
flag and interval is pending (`pending: true`).

The unread summary, web push, `POST /api/v1/my/notifications/read-all` and
`PATCH /api/v1/my/notifications/:id` require `unread_count`, `unread_count_capped` and
`unread_count_observed_at_us` (primary database statement time in Unix microseconds).
PATCH returns 200 with this count. Web accepts only newer observations per viewer.
Swift and .NET adoption of the response and ordering changes is pending (`pending: true`).

## Notification text by kind

`GET /api/v1/my/notifications` and the unread summary no longer return `title`, `body` or
`actor_label`. Each notification carries `kind`, `params` and its relation ids, and the page adds
`actors`, `posts`, `rss_feed_items`, `copyright_notices`, `communities` and `public_texts` maps
keyed by id. Web renders `notifications.kind.*` catalog copy from them in the viewer's locale; MCP
returns the same facts with sanitized public text. Swift and .NET render from the old text fields
and break at this contract flip until they adopt kind-based rendering, tracked as native-client
issues rather than gating the backend change.

The `membership_duplicate_cancelled` kind carries `params.plan` (`plus` or `pro`), the membership
the member still has. Swift and .NET adoption of its copy is pending (`pending: true`).

## Post proof

Web supports proof flags, author uploads, verification badges, administrator downloads and legal
holds. Native adoption of those controls and the proof-request notification copy is pending.
Released clients receive the existing Other report reason for proof flags and can display new
proof-request notifications through their generic notification fallback.

## Topic alias management

`GET /api/v1/topics/:idOrSlug/aliases` returns `{ results: [{ id, alias, topic_id }], page_info }`.
Swift and .NET topic management read records from `results` and page with `page_info.end_cursor`.
Web and Swift management and both native Top Hashtags surfaces unlink by alias UUID.

`DELETE /api/v1/topics/:idOrSlug/aliases/:aliasId` accepts the unlink and responds with
`202` and `{ topic_alias_id, topic_id, status: "unlinking" }`. The alias is already absent from
the topic's alias list. Relation removal and publication refresh finish afterward; a later read
shows the finished state. The web admin client ignores the response body. This staff route is not
an MCP tool. Native evidence comes from [client source](https://github.com/vouchington/vouchington-clients/tree/5d5fb39127eb623bd3fb34f79a3dbefeeb222721)
on main because no tags, releases or release branch were available. Build verification and
transport tests are tracked in [clients #887](https://github.com/vouchington/vouchington-clients/issues/887).

## Topic content attribution

The topic-detail response keeps its existing nullable `topic_content_update` shape. Its current
attribution comes from the topic and survives revision-history expiry; an erased actor makes the
whole attribution null. Web, Swift, and .NET need no response-model change. This adds no history or
rollback surface and makes no new native UI parity claim.

## Hostname identity in presentation

On crawler and integrity screens, hostname links and labels use the hostname string. Their reads
include that natural key alongside factual hostname IDs, so clients can show a useful identity
without exposing a UUID in presentation. The ID remains the API and MCP reference for mutations,
joins, and exact reads. Native clients can adopt the hostname fact when rendering these records;
the added response field does not change their existing request contract.

## Landing page candidate paging

The web picker loads eligible candidates in pages and preserves the current draft while loading
more. Saved content remains visible when its candidate lies on an older page. Re-adding removed
content requires loading its eligible candidate page. Swift and .NET adoption of paging and the
effective item cap is tracked in [clients #541](https://github.com/vouchington/vouchington-clients/issues/541);
the candidate-picker row remains partial for both clients until that work has executable evidence.

## Landing page address conflicts

Creating a landing page, or changing its slug, to one the owner already uses returns HTTP 409 with
`LANDING_PAGE_SLUG_TAKEN`. Clients show their own localized text for the code. Web also stops the
title, slug and subtitle fields at the server's limits. Native adoption is pending.

## Landing page analytics identity

Staff analytics reads identify a landing page by its owner's username and page slug. This matches
the web page's navigable identity while analytics responses retain IDs as data facts. REST and MCP
use the same pair. Swift and .NET route adoption and fixture evidence are tracked in
[vouchington-clients#525](https://github.com/vouchington/vouchington-clients/issues/525).

## Landing page analytics entry points

Web links the owner to a landing page's analytics from the landing pages list and the page editor.
Analytics needs a Plus or Pro membership: an owner without one sees that and a link to the plans
instead of an access-denied page. Swift and .NET adoption of the links and the membership message is
tracked in [vouchington-clients#1105](https://github.com/vouchington/vouchington-clients/issues/1105).

## Landing page analytics computation

When `athena_enabled` in `landing-page-analytics-config` is on, landing-page analytics are computed
by a worker job over Athena and cached in Valkey, so the analytics reads
(`GET /api/v1/my/landing-pages/:pageId/analytics`,
`GET /api/v1/admin/users/:username/landing-pages/:slug/analytics` and the matching MCP tool) no
longer answer from the request. They add `status` (`ready` or `pending`) and `computed_at` (an ISO
timestamp, or null while pending). A cache miss answers `pending` with the existing shape and zero
values. With `athena_enabled` off (the default), reads return zero metrics everywhere with
`status: ready` with a null `computed_at`, and the worker job does nothing. Released Swift and .NET clients ignore the new fields and keep rendering the zeros, which is
today's behavior; adopting clients poll while `status` is `pending` with bounded backoff and stop on
`ready`. Web polls this way. Swift and .NET show a computing state instead of the zeros and poll
their analytics screens with bounded backoff
([vouchington-clients#976](https://github.com/vouchington/vouchington-clients/pull/976)). The Swift
admin rows on a public landing page and a user profile show the computing state without polling.
Evidence: `swift-clients/ui/Tests/VouchaUITests/LandingPagesAnalyticsPendingTests.swift`,
`dotnet-clients/tests/Voucha.Client.Core.Tests/LandingPages/LandingPagesViewModelPendingAnalyticsTests.cs`
and
`dotnet-clients/tests/Voucha.Client.Core.Tests/LandingPages/LandingPageAnalyticsViewModelPendingTests.cs`.
Neither app was run by hand or against a live API.

## Moderation identity in presentation

Staff and member moderation screens display factual labels for reports, integrity flags,
penalties, topic claims, disputes, moderator notes, and review queue entries. IDs remain
in REST and MCP responses for exact references and actions, while titles, slugs, names,
and user identity facts provide the visible label. List producers hydrate these facts
for a page together. Native presentation and its executable evidence are tracked by
[vouchington-clients#526](https://github.com/vouchington/vouchington-clients/issues/526);
this producer change makes no native UI parity claim.

Staff report clusters return `report_count_capped` with the bounded `report_count`, plus
`summary_capped` when `reporter_count` and `reason_breakdown` describe only the bounded sample.
Web marks capped report counts with a compact `+` count (for example, `1K+`) and labels sampled
reporter and reason summaries; native clients should apply the same meanings when adopting this
response contract. Judgement summaries expose precision flags for the report count at judgement
time and the current bounded count; web also marks those lower-bound counts with a compact `+`.

[Producer #8043](https://github.com/vouchington/vouchington/pull/8043) removes
`indicators.velocity_spike` from `GET /api/v1/reports?cluster=entity` and `raid_mode_suggestion`
from `GET /api/v1/communities/:idOrSlug/restrictions`. Web removes both alerts and keeps manual
raid controls. No released build was found with Swift’s required `velocitySpike` decoder.
The producer lands first. [Clients #898](https://github.com/vouchington/vouchington-clients/issues/898)
tracks the Swift and .NET model, UI and fixture updates before native release.

Staff report clusters also return `about_community_moderator`, true when the reported post or comment was
written by a moderator (owner or moderator) of its community, and `GET /api/v1/reports?cluster=entity` accepts
`about_community_moderator=true` to list only those clusters. Released native clients ignore the extra
field and keep working; web shows an "About community moderator" badge and filter, and native adoption
is dependent client work (`pending: true`). The anonymous author rule applies to both: over an
anonymous post, only administrators and the author get `about_community_moderator: true` or find it
with the filter.

## Nullable moderation identity fields

Only administrators and the author may see who wrote an anonymous post. Swift and .NET
accept null in the fields below, and show an anonymous label for a missing appellant
([vouchington-clients#1073](https://github.com/vouchington/vouchington-clients/pull/1073),
[vouchington-clients#1080](https://github.com/vouchington/vouchington-clients/pull/1080)).

Staff appeal responses, for an appeal over an anonymous post or over a warning that came from a
report, when the viewer is neither an administrator nor the appellant:

- `GET /api/v1/appeals`: `appellant_user_id` and `appellant`.
- `GET` and `PATCH /api/v1/appeals/:id`, and `POST .../approval`, `.../delivery` and
  `.../resolution`: `appellant_user_id` and `staff_context.appellant`.

Those detail and write routes also return a null `case_id` on every warning appeal to anyone but an
administrator.

Warnings:

- `POST /api/v1/admin/warnings`: `warning.user_id`, `warning.case_id` and `warning.report_id` are
  null for a warning from a report unless the viewer is an administrator.
- `POST /api/v1/communities/:idOrSlug/warnings`: `warning.user_id` and `warning.case_id` are always
  present, and null unless the viewer is an administrator. `warning.report_id` is also null for a
  warning from a report.
- `GET /api/v1/admin/warnings`: warnings that came from a report are listed to administrators only.
- `GET /api/v1/communities/:idOrSlug/modlog`: warning and appeal decision entries have a null
  `target_user_id`, and warning entries a null `report_id`, unless the viewer is an administrator.

Both warning `POST` routes take exactly one of `userId` or `reportId`, and answer 422 to both or
neither. With `reportId`, the server takes the target from the report. Swift and .NET send one of the
two. For a report row that has both, they send `reportId`
([vouchington-clients#1080](https://github.com/vouchington/vouchington-clients/pull/1080)).

## Feed item text

Feed item `data` holds one body, `markdown`, and one plain-text `description`. The fields `content`,
`content:encoded`, `content:encodedSnippet`, `contentSnippet`, `summary` and `media:description` are
gone. Web renders both. Swift and .NET read `data.description` as plain text (reducing HTML from
older servers to words) for list previews and when an article has no `content_html`, and do not read
the removed fields ([vouchington-clients#1098](https://github.com/vouchington/vouchington-clients/pull/1098)).
Both article pages render the server-rendered `content_html` rather than decoding `data.markdown`.

## Personalized feed story expansion

`GET /api/v1/feeds/rss_feed_items/:feed_type` adds `story_expansions`, keyed by story id, with
`item_ids` of `[official item, matched item, ...up to K followed members]`; every id is also in
`rss_feed_items`. The existing `story_member_pages` previews keep their shape, order and cursors, so
released native clients ignore the extra field and keep working. Web types it; native adoption is
dependent client work (`pending: true`).

## Saved list and community applicant labels

List-item reads and add responses provide a nullable factual entity label alongside the ID, so web
and native clients can identify saved content without displaying an opaque UUID. Missing labels
remain null in REST and MCP; clients render a localized untitled-post label. Community application reads
include applicant profiles for each page, including applicants who have not joined the community;
clients should display the name or username and use a deleted-user label when the profile is gone.
These response additions preserve IDs for mutations and joins. Native presentation adoption remains
dependent client work in [clients #528](https://github.com/vouchington/vouchington-clients/issues/528)
and does not change a parity claim in the feature matrix.

## Community moderation history posts

`GET /api/v1/communities/:idOrSlug/modlog` and the MCP `read_modlog` option return `posts` (by post
id: `title_state` (`shown`, `deleted` or `unavailable`), title, whether the viewer can open it, and the Automod feedback source key when the post
can be reinstated) and `automod_rules` (by action id, for each automod hold, removal or approval a
community rule made: the first 200 characters of the wording that acted, kept after the rule is
reworded or deleted; other entries have no key). REST never returns a null `rule_text`; MCP marks it
as outside text, and returns null only when nothing is left to mark. The web history shows the title,
names the rule and offers Reinstate. Swift and .NET
do not show the post, the rule or Reinstate in moderation history
([vouchington-clients#1072](https://github.com/vouchington/vouchington-clients/issues/1072)). Their
texts and two fixtures are published as pending (`pending: true`): `native.communities.modlog.posts`
and `native.communities.automod-feedback.create.not-applied`.

`POST /api/v1/communities/:idOrSlug/automod/recent-actions/feedback` takes the action's
`source_key` in its body, beside `outcome`, `action`, `reason_code` and `note`. A key in the path
could not hold the `openai_omni` and `spam_detection` keys, which are longer than the router allows
a path parameter to be. Swift and .NET send the key in the path, so their feedback requests answer
404 until they send `source_key` in the body (`pending: true`). The fixtures
`web.communities.automod-feedback.create.default` and
`native.communities.automod-feedback.create.not-applied` carry this request and are pending.

The response carries `returned_to_queue`: true when a reinstated post still waits for approval. Its history entry is a
`hold` with `metadata.returned_to_queue`, which the web labels as returned to the approval queue.
Swift and .NET decode `returned_to_queue`
([vouchington-clients#1118](https://github.com/vouchington/vouchington-clients/pull/1118)) but show
neither the queue message nor that label yet; the texts are published as pending (`pending: true`,
[vouchington-clients#1120](https://github.com/vouchington/vouchington-clients/issues/1120),
[vouchington-clients#1072](https://github.com/vouchington/vouchington-clients/issues/1072)).

## Moderator access to removed community posts

An active owner or moderator of a community can read a post that was rejected or removed from it
through `GET /api/v1/posts/:idOrSlug` and the MCP `read_posts` details, and moderation history
reports it as openable. The REST read carries `community_review_state: "community_removed"` for
that reader, plus optional plain-text `community_rejection_reason` when a community moderator
recorded a non-blank reason (never for platform overrides); the MCP read does not report either
field. Every write stays refused. Web says why the page is read-only and hides voting, saving,
subscribing, sharing, reporting, tagging and comments. Swift and .NET do not handle the value yet
([vouchington-clients#1103](https://github.com/vouchington/vouchington-clients/issues/1103)). The
notice texts and the fixture `native.posts.moderator-removed-community-post` are published as
pending (`pending: true`).

## Moderation history retention

The producer applies the approved moderation history access window to member appeal reads and
keeps public dispute annotations after their source dispute expires. An annotation's
`review_dispute_id` can therefore be null; the web contract accepts that retained provenance.
[Producer #3639](https://github.com/vouchington/vouchington/issues/3639) owns this retention
contract. Swift and .NET handling of expired appeal history and nullable annotation provenance
still need verification; native executable and rendered evidence has not been assessed, so this
change makes no native parity completion claim.

Platform post-removal appeals expose the final author-safe reason through the existing nullable
`public_reason` field. Private transition notes stay in expiring history and are not copied into
new appeals. This changes no response shape or native parity claim.

Staff `GET /api/v1/disputes` and `GET /api/v1/appeals` rows are summaries. AI drafts, internal
notes, claim text, appeal reasons, original decisions and previews load from
`GET /api/v1/disputes/:id` and `GET /api/v1/appeals/:id` when a row is opened, and web shows them in
a modal. Rows carry `has_ai_draft` and `has_draft` flags instead. The staff MCP
`read_moderation_appeal` list mode returns the same summary rows as `GET /api/v1/appeals`; by-id
still returns full detail, so a client that read drafts or notes from the list must read by id.
Member list rows and the MCP `list_my_review_disputes` output are unchanged. Native staff clients
should read details the same way; that work is a vouchington-clients dependent and gates nothing
here.

Staff `GET /api/v1/appeals/:id` (and the staff appeal mutation responses and MCP `read_moderation_appeal`
by-id) also carry `ai_draft_requested_run_status`, the status of the exact requested resolution run,
or null while no run row exists. Staff `GET /api/v1/copyright-notices/review-queue` carries
`form_review.screening.attempt_id` beside the existing `state`. Both are additive and read-only,
so native clients can follow an admitted run with GET reads; their pending fixtures and labels land
without lockstep.

## Copyright filing and staff matches

The web notice form discloses whether a filing will be attributed to a signed-in user or a guest.
It sends that expected filer with the submission so the API can reject a changed sign-in state
before creating a notice. Callers without that pre-submit disclosure do not need the expectation
header. Staff copyright queues expose a bounded first page of possible staydown matches and a
`staydown_matches_has_more` signal; reviewing visible matches reveals the next pending matches on
refresh. A territorial (EU or UK) case card on the staff queue carries `complaint_count` and
`dispute_settlement_count`, not the posters, claimants, complaints or settlements themselves; those
load on demand from the paged `territorial-posters` (one page per batch of targets, a row per target
and poster whose `state` and `informed_at` report the notice sent for that target), `territorial-claimants` (one row per filing receipt), `territorial-complaints` and
`eu-dispute-settlements/staff` collections of `/api/v1/copyright-notices/:id`. Native copyright filing and
staff review remain tracked by the existing parity rows in
`client-feature-parity.json`; this change does not claim new native UI evidence.

The existing copyright staff review surface includes filing-origin restriction rows with nullable
`copyright_notice_submission_id`. Web keeps the withholding and hosted material visible, and
routes review through the filing assessment controls rather than notice-restriction Confirm or
Reverse. The restriction-review REST response and its MCP mirror expose the same nullable filing
source alongside nullable `authorizing_assessment_id`, with exactly one authority source present.
The web mutation ignores that response body; no native field consumer is introduced. Swift and
.NET copyright filing/staff UI remain the existing #1229 gap, without a new parity claim.

Repeat-misuse evidence is a bounded latest-notice window, with a claimant-scoped opaque cursor for
separate later windows. The staff-only claimant REST read and legal MCP tool share the same counts
and window metadata; a window's counts are not cumulative. Web labels each window's oldest and
newest original receipt times in the staff member's UI locale. These times describe the notices
in that count-based window, not a fixed calendar period. Delayed ingestion can make receipt-time
ranges overlap between windows. Native staff presentation must preserve separate window counts
and the receipt-time context; this adds no native UI parity claim.

Staff associate email replies with an existing case by claimant, work, or received date. REST and
legal MCP share a bounded candidate search with opaque continuation; an empty result page can
still have a continuation because the cursor advances over scanned candidates. The selected case
ID remains an API fact used for association. Repeat-infringer account reads include a nullable
username so staff presentation does not use a user ID as its label. Swift and .NET contract
fixtures also cover recognizable uploader and inspectable-image context for possible re-uploads,
including unavailable or deleted content. Native adoption and UI evidence are dependent work under
[clients #527](https://github.com/vouchington/vouchington-clients/issues/527).

Staff copyright reads name the latest AI run of each flow, so a client sees whether the current
attempt is running, finished, failed or expired; a superseded run's outcome is not readable here: `ai_run` is `{id, status}` or null on staff-queue appeals, counter notices and legal
holds (appeal recommendation and submission guidance runs) and on the email-intake detail (email
recommendation runs). `status` is a code (`active`, `succeeded`, `failed`, `expired`), and REST and MCP return the
same run. Native staff copyright queue screens are out of scope for now, by user decision, so no
native catalog copy or fixture exists for AI run status.

Staff can preserve an unlinked copyright email receipt after its private intake is erased and
release that hold by its hold id. The API producer lands before staff web or
native controls; client adoption and UI evidence remain tracked under
[clients #1229](https://github.com/vouchington/vouchington-clients/issues/1229).

## Staff classifier list

`GET /api/v1/admin/classifiers` lists the active prompt provider (`anthropic`,
`openai` or `gemini`) and includes the `agent` and `generate` primitives. The staff-only
`engineering.admin.classifiers.list` fixture has no Swift or .NET consumers.
Released native clients do not read this route. Native adoption remains pending.

## Classifier partition operations

The staff engineering `POST /api/v1/psql/jobs` contract accepts an optional
`classifierRange` with UTC `fromDate`, exclusive `toDate`, and `maxDefaultRows`
for operator-created and operator-retired classifier result ranges. With neither a range nor a first split, creation keeps the crawl-only monthly action.
Web can send `firstSplit` with `classifier` or `user-data-request` for creation without explicit
dates. The partition list reports `first_split_pending` and a `validate_timeout` split refusal.
Swift and .NET adoption of these engineering controls and status fields is pending. Web exposes the range inputs and
confirmation in the PostgreSQL operations page. The engineering operations
surface is marked full for Swift and .NET in the feature matrix, so both native
clients need dependent adoption of this request and confirmation flow before
their engineering parity can include classifier ranges. No member-facing route
or MCP tool changes. Native adoption is tracked in
[vouchington-clients#497](https://github.com/vouchington/vouchington-clients/issues/497).

The same engineering action now accepts `requestRange` for export-request history. Web exposes
creation and guarded retirement of aligned request and attempt ranges. Native engineering clients
need the matching request input and confirmation before this addition has parity; the existing
engineering follow-up tracks the client work.

## Annual integrity penalty review

Staff can inspect bounded queues of active report-abuse penalties due for
annual review and confirm continued enforcement. The producer exposes
`GET /api/v1/report-integrity/penalties/review-due` and
`POST /api/v1/report-integrity/penalties/:id/reviews` to the staff roles that
can apply the penalty. Admin MCP reaches the due queue with `review_due` on the existing
penalty list tools and records a review with `review` on the existing lift tools. Recording a
review, or lifting a report-abuse penalty, rejects a suspended administrator. Due queues use opaque `after` cursors, bounded `limit`, and `page_info`
so staff can inspect later records without first deciding every older case. Swift and .NET
render the due-review queue with cursor continuation and confirmation on their existing
integrity penalty screens ([Clients #492](https://github.com/vouchington/vouchington-clients/issues/492)).

## External vote-weight multipliers

An external ML pipeline writes per-user vote-weight multipliers through
`PUT /api/v1/vote-weight/external-multipliers`: up to 500 `{ user_id, multiplier }` entries
per request, `multiplier` from 0 to 10 or `null` to clear. The route needs the administrator
role, and admin MCP reaches it with the `external_multipliers` option of
`configure_user_vote_weight` under the existing `account-enforcement:vote-weight` scope. Web,
Swift, and .NET have no consumers of this machine route and render no multiplier, so no native
adoption is pending. A user's effective `vote_weight` stays one value on every existing
read: the administrator override when set, otherwise the calculated weight times the multiplier.
Setting or clearing an override always queues an election recompute.

## Topic merge operations

Topic merge admission returns a pending operation, not a destination topic or a completed merge.
The operation ID identifies the exact request; its status URL reads the same operation after a
retry or reconnect. REST and admin MCP expose the same queued, running, completed, and failed
states. Clients show completion only after that operation completes and present a failed preflight
as a rejected merge. Web keeps the submitted merge pending with an explicit status check. Swift
and .NET adoption is dependent client work; the producer lands first.

Native admission and status presentation are tracked in
[vouchington-clients#517](https://github.com/vouchington/vouchington-clients/issues/517); this
producer change does not depend on native implementation.

## RSS feed submission

REST `POST /api/v1/rss-feeds` and MCP `submit_rss_feed` option `submit` return the same pending
import and `status_url`. Option `import` submits the JSON URL list on
`POST /api/v1/my/import/rss-feeds`. Option `import_status` reads the same page as the private
import status endpoint. `status_url` is not an MCP call, so clients poll with `import.id`. Clients
use the completed row's `entity_id` to open the feed, or map its stable `error_code` to localized
copy. Native client adoption is tracked in
[clients #368](https://github.com/vouchington/vouchington-clients/issues/368); the producer lands
first.

## Trending and top sorts

`GET /api/v1/communities` and MCP `discover_communities` accept
`sort=discovery`, the web homepage and community directory default. An active classifier slot
can boost Discovery’s member-based ranking and Trending’s activity ranking. Explicit
`sort=members` stays largest-first. Swift and .NET adoption of Discovery is pending
(`pending: true`). Released clients can keep sending their existing sorts and reading the
same response shape. Clients requesting Trending receive its updated order automatically.

Trending and top are sort options on the search routes, not routes of their own. `GET /api/v1/rss-feeds`
and MCP `discover_rss_feeds` option `search` take `sort=trending` and `time_range` (`day`, `week`,
`month`). `GET /api/v1/communities` and MCP `discover_communities` take
`sort=trending`. `GET /api/v1/hostnames` and MCP `read_hostnames` take
`sort=trust`, which replaces the old top list. Each returns the ordinary search shape with a
sort-key plus id cursor. Trending carries no `trending_score` or count fields. RSS trending takes
`feed_type` and answers 400 for any other filter. Community and RSS trending read a materialized score
refreshed every five minutes, so a new post or follow can take that long to rank. Removed with no alias: `GET /api/v1/hostnames/top`,
`GET /api/v1/rss-feeds/trending`, `GET /api/v1/trending-communities`, and the MCP options
`read_hostnames.top`, `discover_rss_feeds.trending` and `discover_communities.trending`. Native
adoption is a dependent issue in the clients repository; the producer lands first.

## MCP input schemas

`tools/list` publishes no `oneOf` at the root of an input schema. A tool with options lists their names in
`properties.option.enum` and its argument sets under `properties.arguments`, either one object or
an `anyOf` whose entries are titled with their options. `discover_communities`, `read_hostnames`,
`review_integrity_flag`, `apply_integrity_penalty` and `lift_integrity_penalty` take their arguments
directly, without `option`. Calls to every other tool are unchanged.

Swift and .NET read option names from `properties.option.enum` ([vouchington-clients#1037](https://github.com/vouchington/vouchington-clients/pull/1037)).

## Staff RSS feed deletion

The staff REST `DELETE /api/v1/rss-feeds/:id` accepts an asynchronous hard delete with HTTP 202
and `{ "rss_feed_id": id, "status": "deleting" }`. The feed is hidden from discovery when accepted. Its source
associations are then removed in bounded committed pages, followed by the feed row; HTTP 202 does
not mean physical deletion has finished. A feed referenced by retained admin import history
returns HTTP 409 before deletion is accepted. Detail reads may remain available during cleanup;
`GET /api/v1/rss-feeds/:id` is not a deletion-progress endpoint or a completion signal.
The web source manager reports that deletion has started. The staff RSS deletion row in
`client-feature-parity.json` records the web behavior and the native gaps. Native adoption is
tracked by [clients #521](https://github.com/vouchington/vouchington-clients/issues/521); this change
does not claim native UI coverage. There is no MCP feed-delete tool. Completed user feed-import results keep their successful status
after the feed is removed, with no linked feed ID in the result.

## Community moderation MCP handoff

Community admission and moderator promotion return distinct HTTP 409 codes,
`COMMUNITY_MEMBERSHIP_LIMIT_REACHED` and `COMMUNITY_MODERATOR_LIMIT_REACHED`, preserved through
MCP. Staff share these limits. Lowering an admission setting leaves existing memberships and
notification recipients intact. Swift and .NET need localized handling that explains the limit
without retrying the unchanged request; dependent adoption is tracked in
[vouchington-clients#539](https://github.com/vouchington/vouchington-clients/issues/539).

The four community moderation tools use exact `community-moderation:read` and
`community-moderation:write` grants on API keys and OAuth; write requires read and user umbrella
grants cover neither. Web consent and credential selection provide localized descriptions.
Post locks, ban-evasion confirmation, and moderator notes use options on these tools with the
same REST authority. Post and note targets do not require an extra community argument. Native
credential and MCP adoption, including the `participate_in_community` option envelope for joining
and member modmail, is tracked in
[clients #218](https://github.com/vouchington/vouchington-clients/issues/218); the producer lands
first. The [scope module](../overview/architecture/backend/README.md) and
[MCP catalog](../overview/architecture/mcp/catalog.md) own the current contract.

Community-list RSS feed additions return HTTP 422 with
`community_list_feed_limit_reached` and a numeric `limit` through REST. The community moderation
MCP write shares the service's 422 error. Web shows localized guidance using that limit. Native
presentation of this failure is unverified; clients should use the same code and fact when they
adopt it.

## MCP audience selection

MCP API keys choose one eligible server audience, and switching servers clears the prior scope
selection. OAuth apps may offer scopes across audiences; each eventual authorization and access
token still binds to one protected resource. The shared scope catalog exposes server eligibility and
separate moderator/admin and administrator-only eligibility, while web credential pickers and consent group permissions by server with
localized labels. Native agent server selection and credential-picker adoption remain dependent
client work under [the MCP audience split](https://github.com/vouchington/vouchington/issues/3179).
The producer lands first; audience routing does not change tool arguments or results.

## Native conversation titles

Native clients generate conversation titles and save them through
`PATCH /api/v1/my/conversations/:conversationId`. Both Swift and .NET use this route for generated and edited
titles. The server no longer offers a separate title generation endpoint.

## Native in-app MCP session

First-party native chat uses the signed-in native session to mint a user-MCP bearer token without a
second browser authorization. The web settings UI shows the resulting grant beneath its session,
including attestation status and a grant-only revoke action. Web login sessions cannot mint. Native
OTP uses its dedicated entry point, while third-party OAuth consent remains unchanged. The producer
publishes the native OTP and mint contracts before [clients #210](https://github.com/vouchington/vouchington-clients/issues/210)
adopts them in Swift and .NET. See the [authorization decision](security/OAUTH-AUTHORIZATION-SERVER.md#first-party-native-clients).

## Direct-message MCP consent

Direct-message access uses explicit private-data grants, with localized read and write descriptions
on web consent and credential selection. The shared scope catalog now carries these descriptions,
so native credential pickers must recognize them before requesting DM access; umbrella grants do
not include it. Native credential adoption remains tracked in
[clients #177](https://github.com/vouchington/vouchington-clients/issues/177), and MCP option/result
adoption in [clients #218](https://github.com/vouchington/vouchington-clients/issues/218). The
producer lands first. The [MCP catalog](../overview/architecture/mcp/catalog.md) owns the tool
contract; AI chat transcripts are outside this DM decision.

## Brand topic-claim MCP

Brand topic claims use exact `topic-claims:read` and `topic-claims:write` grants on the brand MCP
audience. Web consent and credential selection show the localized descriptions. Umbrella user grants
do not include them. The tools do not award ownership; domain proof or staff review does. Native
consent and credential adoption is a vouchington-clients follow-up; the producer lands first. The
[MCP catalog](../overview/architecture/mcp/catalog.md) owns the tool contract.

Topic-claim list reads expose cursor pagination in REST and MCP. Web claim and dispute flows use
server-side claimant, state, and reviewed-topic filters so an unrelated first page cannot hide a
relevant claim. Native clients consuming these reads must follow `page_info` cursors and preserve
the same filters when adopting the current contract.

## Household MCP consent

Household tools require explicit `households:read` and `households:write` grants. Write requires
read, and umbrella grants cover neither. Web consent and credential selection show localized copy
for both. Native clients need the same descriptions before requesting household access; a dependent
`vouchington-clients` issue is needed. The producer lands first. The
[MCP catalog](../overview/architecture/mcp/catalog.md) owns option and result schemas.

## AI review admission and results

An accepted AI review request confirms that work was queued. Client and staff presentation paths
keep the item pending and read the authorized resource until the saved recommendation or draft is
visible; the enqueue response itself carries no model result. Web implements this separation for
moderation appeals, disputes, reports, copyright review, and copyright email intake.

Staff report judgement and appeal reruns receive opaque exact run IDs. Authorized staff reads of
the parent and run return a durable `active`, `succeeded`, `failed`, or `expired` outcome independent
of queue-job cleanup; the report result includes its actual judgement ID on success. Appeal
exact-run result reads are a new staff-only contract. The report result contract uses `run_id` and
`status` in place of `completed`. Staff dispute reruns return the exact run UUID, and the dispute
read (REST and MCP) carries `ai_draft_requested_run_id` plus `ai_draft_requested_run_status` for the
latest admitted run, separate from `ai_draft_run_id`, the run that saved the current draft. Staff
appeal reads carry the same three fields, and the appeal rerun and exact-run read use the same run
UUID, so a rerun is done when `ai_draft_run_id` equals the queued run. A delayed
failure never overrides a saved draft. Native adoption is pending under
[clients #397](https://github.com/vouchington/vouchington-clients/issues/397). A different judgement, a prior
run's late response, or a transiently missing run cannot complete or release the current pending
admission. Definitive failure or expiry releases its controls so staff can retry; a missing run
remains inconclusive, including after finite retention. A client polling deadline shows a refresh
prompt while keeping the exact admission locked; it does not establish a terminal outcome. Appeal
owners still receive their redacted
appeal view without internal run outcomes. Staff dispute reconciliation and report lists read the
primary. After completion, clients read the originating report directly instead of chasing
collection pages. This lean detail returns persisted report fields and the current judgement
identity or null; matching text never substitutes for a persisted judgement ID. REST and MCP share
moderator/admin access. Native adoption remains in clients #373. Staff report lists
expose `automatic_judgement_enabled` for each report, based on the current community AI setting and
target. The community moderation queue exposes it only to site staff. Clients poll an ordinary
pending report automatically only when this is true; an explicitly admitted staff rerun still polls
when it is false. Member report lists omit the field. Copyright queues refresh every loaded page, and
staff polling stops after a bounded wait with a visible refresh prompt. Native adoption is tracked
as dependent client work under
[clients #373](https://github.com/vouchington/vouchington-clients/issues/373) for reports and
[clients #375](https://github.com/vouchington/vouchington-clients/issues/375) for appeals; the
producer lands first.

## Household membership create

Web reads `membership_pages` from `GET /api/v1/households?access=member` for shared household
previews and continues each membership cursor independently. Swift and .NET adoption is pending.

`POST /api/v1/households/:id/memberships` returns the same membership object as one result of
`GET /api/v1/households/:id/memberships`, including the individual's user id and username.
`PATCH /api/v1/households/:id` is gone. Web does not call either route; its membership type already
matches the list item. Native clients that decode the previous narrower create body, or that call
the removed update route, need a dependent client change. The producer lands first. Household MCP
tools stay out of this change.

## Household invitations

Household invitations have full web support; Swift and .NET client adoption remains pending.

Invitations require the invitee's decision before another user's individual joins a household. Web
provides owner and invitee actions on the household page and opens that page from invitation
notifications. Household MCP tools share the REST authority and invitation lifecycle. Swift and
.NET household management remains partial until these actions and notifications are adopted.
Creating a household, adding a member, and accepting an invitation can return 409 when the
counted admission limit is already reached. Two creates at the same moment can both pass, so
the household can end up with one more than the limit. The error `code` is the contract:
`HOUSEHOLD_LIMIT_REACHED`,
`HOUSEHOLD_MEMBER_LIMIT_REACHED`, or `INDIVIDUAL_HOUSEHOLD_LIMIT_REACHED`. Web toasts code-specific
copy on household create and invitation accept. Native clients should do the same when they adopt
these actions
([clients#470](https://github.com/vouchington/vouchington-clients/issues/470)).

Invitation responses now include the invitee, inviter, and household owner's nullable usernames
alongside their IDs. Web uses those response facts for every page of invitation rows, including
loaded pages, so it never needs to display a household UUID or fetch profiles for each row. Native
adoption should use the same identities and safe fallback when a username is absent.
[Native adoption is tracked in vouchington-clients#470](https://github.com/vouchington/vouchington-clients/issues/470). The producer lands first.

## Provider sign-in conflicts

Provider sign-in resolves an existing identity by provider and provider user ID. A provider email
matching a registered email requires the user to sign in with their existing method and connect
the provider from settings. Web, Swift, and .NET clients should compose that guidance from the
factual conflict code and preserve the existing sign-in and connect flows. The producer lands first;
client copy adoption remains dependent client work.

## OAuth consent identity

Authorization runs in the browser for web and native callers. Consent identifies a registered app
with its selected callback host and an unverified label, alongside localized permission descriptions.
The authorization-request response includes `client_is_unverified`; `client_hostname` is the
metadata host for CIMD/native clients and the selected callback host for registered clients.
The web owns rendering this browser flow; native clients continue to open the authorization URL.
Dynamic registration cannot reserve first-party names or authorize staff resources.

## Browser challenge context

Browser challenge producers identify the operation when rendering a Turnstile widget. Server
verification binds that result to the configured site and the operation being requested. Native
App Attest retains its existing operation tags; clients that embed a browser challenge need the
same action mapping and configured web origin. Native adoption is tracked in
[vouchington-clients#486](https://github.com/vouchington/vouchington-clients/issues/486), with the
producer landing first.

## Low-score mutation challenge

When Cloudflare supplies a low bot score for a cookie-authenticated mutation, the API returns a
challenge-required code and canonical operation tag before running the mutation. Web maps that tag
to the Turnstile action while native clients use the tag in the signed assertion payload. The client
completes that proof and retries the unchanged request once; it does not retry another challenge or
an ambiguous mutation failure. Missing Bot Management metadata leaves the request unchanged, which
is the expected free-zone behavior. Native clients may use a cryptographically verified App Attest
request or operation challenge instead of Turnstile. A native operation challenge selects that
proof path by putting the shared `app-attest` marker in the generic bot-challenge token header;
the marker grants no authority, and the assertion still verifies against the canonical operation.
The generic assertion uses its dedicated bot-challenge App Attest headers, leaving an existing
route-specific challenge for its owning verifier. Before retrying, native clients re-sign that
route proof after generating the generic proof so its monotonic device counter remains newer. The
browser-challenge follow-up remains
[vouchington-clients#486](https://github.com/vouchington/vouchington-clients/issues/486), with the
producer landing first.

## Browser session refresh

Browser credentials use cookies, stable browser-family/platform binding, and optional trusted
Cloudflare fingerprint binding. Renewal rotates the device credential while retaining its original
expiry; replay requires signing in again. Only verified App Attest devices receive native session
lifetimes. Swift and .NET retain JSON transport and must coordinate refresh across callers and
recover through login when renewal fails. Native adoption is tracked in
[vouchington-clients#487](https://github.com/vouchington/vouchington-clients/issues/487).
The producer lands first. Device-bound session proof is a separate browser capability.

## Device-bound browser sessions

Web credential completion can advertise browser-managed DBSC registration on the configured HTTPS
site. Capable browsers prove possession of their registered key when renewing the access cookie;
bound sessions cannot use ordinary device-cookie renewal. Unsupported browsers retain unbound web
sessions. Swift and .NET do not implement this browser protocol and keep their native token and
attestation flows. Registration and renewal responses follow the external DBSC wire format.

## Email verification codes

Email sign-in and account email verification use the shared base32 code contract. Reauthentication
codes are restricted to their requested flow, and requesting a replacement invalidates the older
unused code for that same flow. Email reauthentication stays in the browser or device session that
requested it; replacing one session’s challenge does not interrupt another session’s challenge.
Web login links prefill the code and require deliberate submission.
Swift and .NET OTP input, validation and deep-link presentation must adopt the producer contract;
client implementation is dependent work and the producer lands first.

## Fresh authentication for account settings

Web prompts for fresh authentication before email-address changes, passkey or TOTP enrollment and
removal, and provider connection changes, including Bluesky. The server consumes a separate proof for each mutation,
revokes other sessions, and notifies the primary address captured before the change. Broker
connections carry the proof at authorization initiation. An administrator must complete MFA in the
current session before using staff authority; enrollment alone does not elevate that session.
Fresh proof belongs to the requesting device and session. Users can prove control with their current
primary email, authenticator, a selected owned passkey, or a fresh roundtrip through an already
linked provider. Provider and passkey settings proofs do not add MFA assurance to that session.

Swift and .NET must carry the fresh proof through the same settings actions and handle
`MFA_REAUTH_REQUIRED` by prompting again. Native adoption requires the same provider and passkey proof options and recovery behavior.
The producer lands first; existing native settings calls
without a proof are rejected. Shared email request fixtures include the carrier, and native
behavioral coverage must exercise successful changes, missing proofs, and revoked sessions.

## Community invite recipients

The invite list returns a `users` map with each recipient's `id` and `username`.
Web links the username and shows Deleted user for a missing account.
Swift and .NET do the same, with the web's Unknown user and Declined texts
([vouchington-clients#981](https://github.com/vouchington/vouchington-clients/pull/981)). .NET uses
the web's Pending, Accepted and Revoked texts too
([vouchington-clients#998](https://github.com/vouchington/vouchington-clients/pull/998)); Swift
shows those statuses with its own texts.

## Private community applications

The community detail response for prospective applicants contains only
`application.id`, `application.name` and `application.markdown`. Web loads questions by ID and sends the required
`community_id` to the application address. A mismatch returns 409
`COMMUNITY_APPLICATION_RECIPIENT_CHANGED`. The request field, error code and
translated address-change message are pending on Swift and .NET (`pending: true`).

## Community application review rows

`GET /api/v1/communities/:idOrSlug/applications` and MCP `list_applications` return summary rows
under `community_application_summaries`: applicant, status, a message preview, `answer_count`, and
`created_at`. Answers and the full message load from `GET .../applications/:id` (MCP
`read_application`) when a moderator opens a row. Swift and .NET consume the list fixture and must
move to the summary type with the producer. Client work is dependent and does not gate this
repository.

## Community application question limits

`PUT /api/v1/communities/:idOrSlug/application-questions` and MCP `set_application_questions` cap a
community's questions and each select question's options. An over-cap request returns HTTP 409
with `COMMUNITY_APPLICATION_QUESTION_LIMIT_REACHED` or
`COMMUNITY_APPLICATION_QUESTION_OPTION_LIMIT_REACHED`, preserved through MCP. Developers configure
both caps in `community-application-limits-config`. Web, Swift, and .NET form editors need
localized handling that explains the limit without retrying the unchanged request. Client work is dependent and does not gate this repository.

## Community agent prompt list pagination

The moderator-only REST prompt list returns a bounded page with an opaque `page_info` cursor. Its
`slot_info` remains a creator-wide allocation summary across communities, independent of the
current community page. Prompt creation is capped per creator and community; a full cap returns
`COMMUNITY_AGENT_PROMPT_LIMIT_REACHED` with HTTP 409. This is a REST-only surface; no MCP prompt
creation or listing tool exists. Web and native consumers must continue through pages instead of
treating the first response as the complete list. Native adoption is tracked in the client parity
contract.

## Post time range

`GET /api/v1/posts` and `GET /api/v1/communities/:idOrSlug/posts` (MCP post search and
`read_community` option `posts`) accept a `time_range` code. On post search, omitting the range
leaves the age filter off. An explicit finite code, including `1m`, is a strict age filter, and
continuation keeps that first-page bound. Explicit `all` is also unfiltered, and its cursors are
not interchangeable with an omitted range. Community post lists keep their own default age bound
and do not treat drafts as an opt-out.
For post search, Swift and .NET must offer a Default choice that omits `time_range`, alongside
the explicit web range options, and send a code only for an explicit choice. They must page with
the returned cursor under the same range. Client work is dependent (vouchington-clients#537) and
does not gate this repository.

## Shared post discovery filters and ranking

REST post search, community post lists, and MCP post search share one discovery walk. Trending
posts are `GET /api/v1/posts?sort=trending` on REST and the same sort on MCP. Hot and trending
pagination uses an opaque cursor tied to a fixed-epoch rank; near-tie order can differ from
request-clock ranking, and cursors from the prior rank are refused. Each page orders by its sort
key and stops at `limit + 1`. A short page has `has_next_page` false. Keyword relevance orders by
ranking score, then id. Hashtag terms are ANDed together after linked aliases collapse to their
topic. Excess hashtag terms are rejected equally by REST and MCP. A similar-post seed that a
signed-out reader cannot read returns an empty page on both surfaces. Signed-in search omits
authors, topics, and hostnames that caller has muted or blocked.
Native catalog and result-fixture adoption remains tracked in
[vouchington-clients#398](https://github.com/vouchington/vouchington-clients/issues/398); this
producer contract makes no new native UI parity claim. REST post-list cursor and time-range adoption
remains tracked in [vouchington-clients#537](https://github.com/vouchington/vouchington-clients/issues/537).

The public posts RSS document exposes Atom `rel="next"` only when the post-search page has another
row. The link carries the opaque cursor and the same filters. This is an external feed-reader
contract and makes no native RSS client parity claim.

## Comment descendant head pagination

REST and MCP page immediate-child heads and attach bounded reply previews. A continuation cursor
advances past inspected heads, so a page may be short or empty while `has_next_page` remains true.
Clients follow `page_info` rather than inferring completion from result count. Individual responses
order their ids; concatenated pages need not preserve global descendant-id order. Replies beyond a
preview are expanded through the same descendants call rooted at a returned comment, including a
placeholder. Web preserves that route through comment permalinks and its existing pagination.

Swift and .NET adoption is tracked in
[vouchington-clients#543](https://github.com/vouchington/vouchington-clients/issues/543) and does not
block the producer. No native parity completion is claimed here.

## Story and experience search pages

`GET /api/v1/posts?post_types=story` and MCP `read_posts` rank story posts with the normal post
page for new, best, and hot. A story post is included when `story_posts` links it to a live story
that has a feed item in an enabled, discoverable, undeleted feed. REST and MCP `read_posts` search
use that same post page, with `post_types=experience` and enum-validated result and credit-score
filters, and return
`page_info`. Clients page with the returned post cursor. Swift and .NET follow the producer and
do not gate this repository. Topic experience insights use MCP `read_topic` with the
`experience_insights` option and `topics:read`; experience search uses `posts:read`. Clients
request those resource scopes.

Swift and .NET adoption of the renamed post discriminator, search fields, template key, topic
counts, and community settings is pending. All REST clients use `post_type=experience`,
`experience_template_key`, the `experience_*` search filters, and `should_allow_experience_posts`.
Topic responses use `experience_insights` and count `experiences`. Activity digests use
`params.experiences`, and growth metrics use `posts_by_type.experience`.

## Topic experience timeline and summary

Web opens a topic on Experiences when reports are available. The timeline reads the typed facts
returned in `post_experience_facts` and follows the keyset continuation of the existing
topic experience search. The outcome summary uses the bounded public
insights cohort and is available at `GET /api/v1/topics/:idOrSlug/experience-summary`. Free-form
reports count together and pending outcomes are excluded. Post detail provides referral topic
links for all REST clients.

Swift and .NET open a topic's Experiences on the same summary, timeline and dated list
([vouchington-clients#1101](https://github.com/vouchington/vouchington-clients/pull/1101)). Their
list has no search box and no hot sort. Under an empty list they show the title and the web's
"Try adjusting your search or filters" line
([vouchington-clients#1118](https://github.com/vouchington/vouchington-clients/pull/1118)). Referral topic links on post
detail are pending in both apps.
MCP keeps the existing topic insights option.

## Experience post summary

Swift and .NET show the summary line of an Experience post with the `shared.experienceTemplate.*`
names and a date in the reader's language, and leave out a value they do not know
([vouchington-clients#1062](https://github.com/vouchington/vouchington-clients/pull/1062)). Swift shows it on post
cards and post detail; .NET shows it on post lists, post detail and profile history.

## Household experience subjects

The experience composer defaults to the author. A household owner can choose an individual from
`GET /api/v1/my/experience-subjects`. Prefill uses that individual's financial profile through the
optional `subject_individual_id` query parameter on `GET /api/v1/my/financial-profile`. Experience
creation accepts the same optional subject ID. An opted-in financial profile update uses
`PUT /api/v1/my/financial-profile?experience_post_id=<id>` after saving the post. Only the author
and administrators receive the private subject in the REST detail response. Removing the
authorizing membership clears the private link.

For approved card applications, web offers a separate unchecked option to add the primary card or
rewards-program status. After publishing, web uses
`PUT /api/v1/my/experience-profile-records/:postId` to save it for the report's subject.

The owner reads or changes a member's financial profile only after that member allows it.
`PUT` and `DELETE /api/v1/households/:id/financial-access` grant and withdraw the caller's own
consent to that owner; withdrawing clears it in every household they share, so a client updates the
other rows too. Household memberships carry `financial_access_granted` (null when it does not apply to the
viewer). Experience subjects, and a post's `experience_subject`, carry `awaiting_financial_access`; while it is true, web neither
prefills nor offers to save that member's profile. Swift and .NET show the state and the member's
control on the household page
([vouchington-clients#1058](https://github.com/vouchington/vouchington-clients/pull/1058)). The
`settings.householdFinancialAccess.experienceNotAllowed` copy is pending (`pending: true` for both),
because neither app can write an experience for a household member.

Web supports the household chooser and profile sync. Swift and .NET adoption is pending
([vouchington-clients#1077](https://github.com/vouchington/vouchington-clients/issues/1077)). Released
clients can continue omitting the fields and creating experiences about themselves. MCP retains its
existing author-subject behavior.

## People, sources and lists in search

`GET /api/v1/search` returns `people`, `sources` and `lists` beside the existing groups, and
`group=people|sources|lists` searches only that group. A failed search of one group fails the
request, where the combined search returns that group empty. `people` is empty for a signed-out
viewer. Web shows the three groups in the top bar. Swift (`pending: true`) and .NET
(`pending: true`) adoption is tracked in
[vouchington-clients#1104](https://github.com/vouchington/vouchington-clients/issues/1104).

## Web search pages

`GET /api/v1/web-search` and MCP `search_web` accept `after`, the opaque `page_info.end_cursor` of
the previous page. Content matches rank within a capped chunk set (`web-search-config.chunk_cap`)
and URL-string matches follow them, so a page can be short; `has_next_page` and `end_cursor` are
the only signal that more exists. A cursor is bound to its query and a foreign or malformed one is
HTTP 400 on REST and `Invalid cursor` on MCP, as the other cursor routes do. Web already pages
through `usePaginatedList` and keys rows by `url.id`. Swift and .NET adopt `after` as dependent
clients-repo work and do not gate this repository.

## Relation admission

REST and MCP share the same refusal when an account cannot add another follow or subscription of
that type. The API returns HTTP 409 with `RELATION_LIMIT_REACHED`; clients compose localized
recovery guidance from the code and requested action. Web retains the previous
button state and explains that removing another relation of the same type frees room. Imports
report skipped additions rather than presenting them as successful follows.

Related URL additions use the same refusal code and status when a post has no remaining
capacity. REST and MCP share that decision, including source URL creation and story projection
writes. Existing active relations remain valid when capacity is lowered; adding another URL
requires removing enough active relations to make room. This preserves the existing response
shape and makes no new native UI parity claim.

Swift and .NET show the follow, subscribe and skipped-import refusals
([vouchington-clients#947](https://github.com/vouchington/vouchington-clients/pull/947)).

## Hacker News reference facts

REST and MCP expose the same stored Hacker News facts for posts, feed items, and story members:
list reads carry batched counts, and individual detail reads carry bounded reference links.
Hiding references suppresses these facts and leaves a requested reference filter inactive in both
transports. Pausing external lookups changes freshness independently of presentation.

Personalized feeds apply the reference filter before deduplication and pagination. The web time-range
cap controls the checkbox interaction without changing the API's accepted time ranges. HN-filtered hot
searches retain hot ranking for every range, but the server restricts their eligible cohort to at most
30 elapsed days; narrower requested windows remain narrower.

REST and MCP post feeds walk eligible deliveries in sort order. Clients continue with
`page_info.end_cursor` only while `has_next_page` is true, and they keep the same filters.

Swift and .NET must remove the personal discussions preference and client-side lookup, consume stored
reference facts, and honor the producer's visibility behavior. Their adoption remains dependent work
in [vouchington-clients#532](https://github.com/vouchington/vouchington-clients/issues/532); this producer
change makes no new native UI parity claim.

## Personalized RSS horizon and follow union

Personalized RSS returns the recent publication horizon, including when callers request a longer
time range. The existing narrower selection remains narrower. RSS `all` and `any` both match
followed sources or followed topics. A direct item matching both appears once. Share deliveries
keep their independent identities, and their target items must also be recent.

The feed shares one inspected-row cap across direct and shared deliveries. A matching lookahead
continues after the last returned delivery. If the cap stops the walk first, the page may be short
or empty, and `end_cursor` continues after the last inspected delivery. Clients use the opaque
cursor while `has_next_page` is true and preserve the feed filters. Native callers use the default
horizon. See the [native horizon contract](https://github.com/vouchington/vouchington-clients/issues/546)
and [native empty-page handling](https://github.com/vouchington/vouchington-clients/pull/787).

## Community ban moderation

Community ban history uses paged summaries; moderators open a ban to read its reason and lift it individually. The explicit confirmed lift-all action can refuse protected issuers or a bounded batch, in which case permitted bans can be lifted individually. REST and MCP share these operations and outcomes. Native adoption is tracked in [clients #555](https://github.com/vouchington/vouchington-clients/issues/555); the producer lands first and this change makes no native UI parity claim. Swift and .NET label each ban Active, Lifted or Expired and offer lifting only for an active ban ([clients #1017](https://github.com/vouchington/vouchington-clients/pull/1017), [clients #1003](https://github.com/vouchington/vouchington-clients/pull/1003)).

## Unified post writes

Topic recommendations, story discussions, and RSS link discussions use the post write contract.
Their specialized validation and preparation still run behind that contract; recommendation edits
retain ownership and pending-state rules, and story creation retains source discoverability.
Web submits these sources through post creation and uses the ordinary post mutation response.
Swift and .NET adoption is tracked in
[vouchington-clients#544](https://github.com/vouchington/vouchington-clients/issues/544) and follows
the producer without gating this repository.

## Topic follower context continuation

The topic follower preview lists people the viewer follows who also follow the topic, newest
viewer follows first, with user id as the stable tie-breaker. The optional `after` cursor advances
that preview through viewer-follow rows; it does not enumerate the topic's raw follower population.
Existing visibility filtering is unchanged. The `total` and `users` field names and types remain,
while `total` is a lower bound when `total_is_exact` is false. The response adds `total_is_exact`
and `next_cursor`.

`users-work-config.topic_follow_context_count_cap` bounds the reported count and
`users-work-config.topic_follow_context_inspect_limit` bounds inspected viewer follows. The
producer sets hard maxima for both fields. `total_is_exact` is false when eligible matches exceed
the count cap or may remain uninspected. Exactly the cap is exact when the entire suffix was
inspected and exactly that many matches were found. Render a localized `{{count}}+` for a
non-exact count, including a lower bound below the cap when visible matches are sparse. A response
with `total: 0`, `users: []`, and a non-null `next_cursor` is incomplete; clients must preserve the
continuation. Each continuation count describes that suffix and must not be summed with counts
from other pages.

Web continues until it has filled its five-person preview or the cursor is exhausted, without
skipping eligible users. Swift and .NET show the same followed-people preview with continuation and
lower-bound counts
([vouchington-clients#949](https://github.com/vouchington/vouchington-clients/pull/949)), the positive
and negative vote groups, the "and N more" overflow line and the "Follow this topic" heading
([vouchington-clients#981](https://github.com/vouchington/vouchington-clients/pull/981)).

## Personal eval keys

GET `/api/v1/communities/:idOrSlug/classifier-slot` returns the optional top-level field
`personal_evals_enabled` alongside `classifier_slot`. Show personal eval controls only when
the field is `true`. An absent field means unavailable. Swift and .NET adoption of this field
is pending (`pending: true`).

The server lists only eligible suites. Options and history include the suite’s `classifier_slug`
and `created_at`. Clients format suite labels with a localized untitled fallback and derive run
references from the submission ID. Swift and .NET adoption is pending (`pending: true`).

The options response includes a suite `preview` and the requester’s ten latest personal
`runs` with job ID, suite ID, model, status and attempt counts (passed, failed and errors).
POST returns the same ID used in published history. The preview and run summaries are pending
for Swift and .NET (`pending: true`).

POST `/api/v1/communities/:idOrSlug/personal-evals/suites` with `rule`, `text` and `matches` also
takes the optional `automod_action`, which decides the question the rule is asked. Send the action
the rule would have, so an Approve rule is tested as a description of posts to approve. Swift and
.NET adoption is pending (`pending: true`).

POST `/api/v1/communities/:idOrSlug/personal-evals/suites` takes a `rule` string, sample
`text` string and expected `matches` boolean. Moderators can also pass `revision_ids`,
`matches` and a `source` with a local post ID or custom title and body. Omitting `set_id`
creates a set. Revision submissions return the set `id` and `pilot_id`. GET
`/api/v1/communities/:idOrSlug/personal-evals` with `set_id` and `pilot_id` returns
`status` and a `revisions` array with each `revision_id`, `score` and threshold `curve` after publication. Swift and .NET adoption is pending (`pending: true`).

Web moderators use GET, PUT and POST on `/api/v1/communities/:idOrSlug/personal-evals`
to manage suites and save keys. Owners can GET `/api/v1/my/eval-provider-keys` and DELETE
`/api/v1/my/eval-provider-keys/:keyId` even without moderation access or rollout. Account
revocation is pending on Swift and .NET (`pending: true`). Only the provider, identifier and last four characters
identify a saved key. The model warning, key controls and public or custom case restriction
are pending on Swift and .NET (`pending: true`).

## Classifier evaluations

- Admin sets, cases, prompt comparisons, threshold calibration and promotion are web-only for Swift and .NET under the admin eval flag.
- Swift and .NET support is pending for personal OpenRouter credentials, Decisions model choices and moderator prompt version selection.
- Community sets, pilots, quota and personal runs are web-only for Swift and .NET under the moderator eval flag.

GET `/api/v1/evals` lists non-active community prompt versions with `platform_eligible` and reports `active_platform_eligible` for the active prompt. The picker uses `active_provider` and each version’s `provider` to match personal keys. Pass `setId` and the returned `versions_next_cursor` as `versionBefore` to fetch older versions. Use `versionId` with `setId` to revalidate a selection. Community personal-eval suites also report `provider`. POST `/api/v1/evals/:setId/cases` accepts an optional `pilotPromptVersionId` for the automatic community pilot. GET on the same route returns `pilot_available` for each case based on remaining pilot quota. Swift and .NET support is pending.

GET `/api/v1/evals` includes `case_count`, `active_model`, `active_prompt_created_at` and `last_status`. Run lists include the first arm’s `verdict`. Run details include `failures` with distinct attempt kinds and sanitized provider identifiers or HTTP status when available. Raw provider messages can quote private inputs and are discarded. Swift and .NET support is pending.

GET `/api/v1/evals` includes `grader_kind` for each suite. Administrators can POST to `/api/v1/evals` with a classifier slug or a `graderKind` of `story_choice`, `story_post` or `topics`. POST to `/api/v1/evals/:setId/cases` freezes live candidates according to the set. Clustering supports lower thresholds. History includes `judge_model` for judged runs and details include per-arm rubric or topic metrics. Swift and .NET support remains pending.

A run can leave a saved case out. GET `/api/v1/evals/:setId/cases` reports why in `skip_reason`
(`rule_action_changed`, `source_deleted` or null); mark such a case as not running and offer no
pilot for it. GET `/api/v1/evals` counts only running cases in `case_count` and `has_cases`, reports
the others in `skipped_case_count`, and judges `personal_allowed` by the running cases. The
personal-eval options list only suites with a case that can run. When a rule's action change is why
no case can run, starting a run returns HTTP 400 with `EVAL_CASES_RULE_ACTION_CHANGED`. A pilot
refused for that reason returns HTTP 400 with `EVAL_CASE_RULE_ACTION_CHANGED`, which speaks only for
the piloted case: its rule's action changed after it was saved, and other cases may still run. Swift
and .NET adoption is pending (`pending: true`).

### Embedding calibration

GET `/api/v1/embedding-calibration` and POST to its `samples`, `labels` and `applied-thresholds` resources are restricted to administrators with admin evals enabled.
Web supports sampling, labelling and applying a suggestion. Swift and .NET claims are pending.

## Podcast playback position

Web sends a required `playback_session_id` (a random UUID held in memory for one player
mount) and `sequence` (a non-negative integer incremented before queueing each report)
on `PUT /api/v1/podcast-episodes/:id/playback-position`. Within the last saved session,
older and equal sequences return 204 without changing progress or completion. Saves from
different players apply in arrival order. Swift and .NET send both fields, with one in-memory
session per player
([vouchington-clients#990](https://github.com/vouchington/vouchington-clients/pull/990)).
Evidence: `swift-clients/core/Tests/VouchaCoreTests/EndpointAdditionalTests.swift`,
`swift-clients/ui/Tests/VouchaUITests/PodcastPlaybackControllerConcurrencyTests.swift`,
`dotnet-clients/tests/Voucha.Client.Core.Tests/Api/VouchaApiClientRssAndPostsTests.cs` and, as a
source audit of the player page,
`dotnet-clients/tests/Voucha.Client.Core.Tests/NewsFeeds/MediaPlaybackPageSourceTests.cs`.
Neither app has saved a position against a running API.

## API key confirmation

`POST /api/v1/my/api-keys` and `POST /api/v1/my/api-keys/:id/rotate` require `re_auth_token`, the
same one-use proof as the account settings actions, and reject a call without it with
`MFA_REAUTH_REQUIRED`. Revocation is unchanged. Web prompts, then finishes the create or rotation
with the typed values. Swift and .NET do the same
([vouchington-clients#1035](https://github.com/vouchington/vouchington-clients/pull/1035)). When the connection is lost after
the request is sent, both say that a key may exist and read the key list again
([vouchington-clients#1063](https://github.com/vouchington/vouchington-clients/pull/1063)).

## Account deletion and app connection confirmation

`DELETE /api/v1/users/:idOrSlug` on your own account and approval on
`POST /api/v1/oauth/authorization-requests/:id/decisions` require `re_auth_token`, the same one-use
proof, and reject a call without it with `MFA_REAUTH_REQUIRED`. Denial and administrator deletion of
another account are unchanged. Web prompts, then finishes the action. Swift and .NET ask for the
same confirmation before deleting the account
([vouchington-clients#1041](https://github.com/vouchington/vouchington-clients/pull/1041)). App connection approval is a
web page, so neither app sends it.

## Author access to unpublished community posts

The author of a community post that waits for approval or is held by automod can now read, edit and
delete it through `GET`, `PATCH` and `DELETE /api/v1/posts/:idOrSlug` and the matching MCP tools,
and can read its images through `GET /api/v1/posts/:idOrSlug/images`. The REST read carries an
optional `community_review_state`, which is `pending_approval` or `automod_held` for that author. Its
`community_removed` value is for moderators
([Moderator access to removed community posts](#moderator-access-to-removed-community-posts)).
The author can also add and remove its hashtags, and the read omits `can_follow_experience_series`.
The MCP read does not report `community_review_state`. Web shows the state, keeps tagging open, and hides voting on the
post and on its tags, saving, subscribing, public sharing and comments. The API refuses the votes,
saves and comments. Swift and .NET say why the post is hidden, show it alone with
Edit and Delete, and hide the actions the API refuses
([vouchington-clients#1085](https://github.com/vouchington/vouchington-clients/pull/1085)).

## Author access to rejected community posts

The author of a waiting community post that a community moderator rejected (not removed, not
overridden by platform staff, not rejected by the platform, and not blocked for `sexual_minors`) can
read it read-only through `GET /api/v1/posts/:idOrSlug` and the matching MCP `read_posts` details.
Post writes (`PATCH`, `DELETE`, voting, commenting, bookmarking, locking), image reads, lists and
notifications stay closed (and web hides the tags page and related-tag asides). The REST read
carries `community_review_state: "community_rejected"` for the author and an optional plain-text
`community_rejection_reason` for the post's author and active community owners and moderators
when a community moderator recorded a non-blank reason. Platform overrides
never expose their reason code or private note as `community_rejection_reason`. The field is omitted
when there is no reason and is never sent to anyone else, in notifications or in public caches. The
MCP read does not report `community_review_state` or `community_rejection_reason`. Web renders the
reason as plain text on the post (and nothing extra when absent) and tells community moderators next
to the reason field that the author will see it. Swift and .NET adoption is pending (`pending: true`
for both). The notice texts, moderator hint text, and fixture
`native.posts.author-community-review.community-rejected` are published as pending.

## Comments waiting for review

`POST /api/v1/posts` returns `can_edit_content`, `can_delete` and `can_lock` for a new comment, as the
comment list does. Swift and .NET already decode these fields, so they need no change.

Web shows "Pending review" above a comment whose `clearance_status` is `pending` or `in_review`, in the
thread, on the comment's own page and on the comments above it. Swift and .NET do not show it yet
([vouchington-clients#1125](https://github.com/vouchington/vouchington-clients/issues/1125)).
