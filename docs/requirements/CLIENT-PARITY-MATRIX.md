# Client Parity Matrix

Rendered, functional UI parity across web, Swift, and .NET is tracked in
[client-feature-parity.json](./client-feature-parity.json). That file is the source of truth and a
cross-repo contract with `vouchington/vouchington-clients`. This page explains how to read it, lists
the smaller gaps it does not show, and holds the client rules no check enforces.

- A route, endpoint, response type, or navigation catalog entry is not UI evidence. A rendered
  native status needs a real presentation path.
- Every native `full` claim needs an executable behavioral test, or an explicitly declared
  source-audit test. A source audit verifies UI wiring where framework-owned code cannot execute;
  it is not behavioral evidence.
- Native evidence paths are relative to the clients repository, which validates them. Web paths are
  relative to this repository. This repository does not assert that an external checkout has
  tracked files.
- A new or changed REST route, query parameter, or MCP tool parameter needs a parity decision
  before it ships. The producer lands first; client work is a dependent issue in the clients
  repository. If a client is left behind, add a line under [Open gaps](#open-gaps).
- Delete a gap's line once every client named in it has adopted the change. Do not describe
  finished work or restate a request or response shape here: the pull request, the types, and
  `api-fixtures/v1` hold those.
- Copy and fixtures that a client has not adopted are marked `pending: true` in the
  native-consumer manifest and the fixture corpus, and are not repeated here.
- Lifecycle parity is executable through the scenario ids in
  [`api-fixtures/v1/lifecycle-scenarios.json`](../../api-fixtures/v1/lifecycle-scenarios.json).

See also: [Native Client Strategy](../overview/architecture/native-clients.md),
[Client Intent Parity](./navigation/CLIENT-INTENT-PARITY.md), and
[Native Parity Interactions](../checklists/native-parity-interactions.md).

## Open gaps

Each gap applies to both Swift and .NET unless it names a client. A gap with no link has no issue in
the clients repository yet.

- Swift and .NET are pending for `community_application_received`, its localized title and body, and opening the community applications page.
- Swift and .NET still need to explain `COMMUNITY_APPROVED_MEMBERS_ONLY` when a public community temporarily restricts joining.
- Swift and .NET are pending for community invitation notifications, previews, link copying, and accepting or declining by invitation ID.

### Post deletion

- Swift and .NET still need to tell administrators when Delete only removes a post from the
  community, explain the author’s appeal and offer a separate, explicit second Delete.
  Send `expected_removed=true` only after observing `removed_from_community` on the post or
  staff report. Refresh on HTTP 409 and require a new decision.

### Folded comments

- Swift and .NET still need to honor `comment_fold_reason` in threads and permalink trails and remember revealed comments for the page view.

### Calls that fail today

- Send RSS feed, RSS item, and landing page views and clicks as a batch to `POST /api/v1/events`.
  Both apps still call the removed beacon routes.

### Accounts and settings

- Add a passkey or authenticator app
  ([clients #1045](https://github.com/vouchington/vouchington-clients/issues/1045)). Staff without a
  second factor have to add one on the web.
- Handle `USERNAME_RESERVED` when a member chooses a username.
- Handle `PASSKEY_VERIFICATION_FAILED` at the second sign-in step by saying to try again.
- At the second sign-in step, show "Invalid verification code" only for `MFA_CODE_INVALID`. For
  `LOGIN_ATTEMPT_EXPIRED`, show `shared.loginAttemptExpired`.
- Reuse an unused fresh-authentication proof for `proof_ttl_seconds` instead of prompting again.
- Offer the fediverse opt-in with the member's `@username@domain` address, and show a server's
  `integration_status`.
- Confirm direct-message recipients with `expected_recipient_ids`. On a 412, preserve the draft,
  show the current group and require another send. Explain participant limits and restrictions when adding a member.
- Send an `Idempotency-Key` when adding a spending entry, card or rewards status, and reuse it when
  the member adds the same thing again right after a failed add. Without it, adding again after a
  lost response saves it twice. Take a new key once another entry is added or the list is opened
  again, or a second entry added on purpose is dropped. Treat a 404 when removing one of
  these, or a point valuation, as removed.
- Show the member's `bluesky_account` on their profile, and offer "Share on Bluesky" on approved
  posts everyone can see.

### Posts, feeds, and search

- Handle `NAME_SEARCH_TOO_LONG` (whose `limit` is the current maximum) using
  `shared.searchWordLimit`.
- Handle `POST_TITLE_TOO_LONG`.
- Read `post_markdown_max_length` from `GET /api/v1/content-limits` and warn before posting. Handle
  `POST_MARKDOWN_TOO_LONG`, whose `limit` is the current maximum.
- Send an `Idempotency-Key` with each direct message and modmail reply, and reuse it when the member
  sends the same text again after a failed send. Without it, a resend after a lost response posts twice.
- After sending a direct message or modmail reply, or finding that a moderator resolved the thread,
  request the latest messages with `consistency=primary`. On failure, show
  `shared.requestError.threadRefresh` and retry the same read without resending the message.
  Omit consistency on page load and when loading older messages (#10785, #10837).
- Handle `POST_WRITE_SERIALIZATION_CONFLICT` as a retryable write. Web has this gap too.
- Show the retry time from `POSTING_COOLDOWN` and `CONTRIBUTION_QUOTA_EXCEEDED`, and the plans link
  when `can_upgrade` is true.
- Save an edited review's ratings in one request with `PUT /api/v1/posts/:idOrSlug/ratings`.
- Change the experiences linked to an existing review
  ([clients #1124](https://github.com/vouchington/vouchington-clients/issues/1124)).
- Write an experience about a household member, and save it to that member's profile
  ([clients #1077](https://github.com/vouchington/vouchington-clients/issues/1077)).
- Show the latest experiences of a series on community post lists. Both apps show them only on post
  feed and profile cards.
- Search a topic's experiences, and sort them by hot
  ([clients #1134](https://github.com/vouchington/vouchington-clients/issues/1134)).
- Show referral topic links on an experience's post detail
  ([clients #1134](https://github.com/vouchington/vouchington-clients/issues/1134)).
- Use proof flags, author uploads, verification badges, and the staff proof controls.
- Read `story_expansions` in the personalized feed.
- Page web search with `after`.

### Topics and profiles

- Open a topic from a list on its `default_subpage`. Both apps decode the field and do not use it.
- Show a plus on counts when `counts_are_minimum` is true. Both apps decode the field and do not use
  it.
- Hide profile tabs that `user_metrics.lists_visible` says the viewer cannot open.
- Read topic asides from `GET /api/v1/topics/:idOrSlug/relation-previews`.
- Page a topic's parents and children independently, and show each total.
- Show the owner’s bio on a public landing page from `user_bio_html`, not as raw Markdown.

### Topic claims

- Topic claim links and decision notices need native support for the `topic_claim` entity and `topic_claim_verified`, `topic_claim_rejected` and `topic_claim_revoked` kinds (#10408).
- Topic claims need claimant status and retry, paginated staff review and revocation, and cursor support for the pending claims tool (#10408).

### Communities

- Send `review_version`, or a report's `target_review_version`, when a community moderator rejects a
  waiting post, and handle `COMMUNITY_POST_CONTENT_CHANGED`
  ([clients #1127](https://github.com/vouchington/vouchington-clients/issues/1127)).
- Send `community_id` with a private community application, and handle
  `COMMUNITY_APPLICATION_RECIPIENT_CHANGED`.
- Explain the application question and option limits, and the community list feed limit.
- Offer the `discovery` sort for communities.
- Show a link to the person's bans in place of Join when the community's `has_active_ban` is true
  or its ID appears in the directory response's `active_ban_community_ids`.
- Manage a community's classifier slot, moderator eval runs, and personal eval keys. Mark a saved
  case that a run leaves out, with its `skip_reason`. Read `classifier_slot` after a community is
  archived or a moderator loses access; do not assume the slot is gone.

### Households, billing, and notifications

- Read `membership_pages` for shared households, and explain the household limit codes.
- Drop a household invitation that fails with `HOUSEHOLD_INVITATION_NOT_PENDING`, reload the households, and say it was already answered or revoked.
- Explain `HOUSEHOLD_INVITATION_SELF` and `HOUSEHOLD_INVITEE_ALREADY_MEMBER` in the invitation form. Keep a changed relationship when the response returns an existing invitation with different details.
- Confirm a Stripe return with `POST /api/v1/my/checkout-confirmation`, and resume identity
  verification with `POST /api/v1/my/identity-verification/session-url`.
- Explain the paid, staff-grant, and busy conflicts when staff grant or revoke a membership, and a
  closed refund (`MEMBERSHIP_REFUND_CLOSED`).
- Show open refund operations from `refundable-charges` (id, requested_at, amount, stopped,
  cancellation_pending), warn before dropping a cancellation and translate `MEMBERSHIP_REFUND_STOPPED`,
  `MEMBERSHIP_REFUND_BUSY`, `MEMBERSHIP_REFUND_COMPLETE` and `MEMBERSHIP_REFUND_NOT_FOUND`.
- Use `titleWithCommunity` for warnings with a community name and show `community_name` in My Warnings.
  Keep the generic title when the name is unavailable.
- Pass the community's name to the ban notification title, with `fallbackCommunity` when it is not
  sent, and show `community_name` in the list of a person's bans.
- Show `N+` when `unread_count_capped` is true, refresh on `poll_interval_seconds`, and ignore an
  unread count observed earlier than the one on screen.
- Handle `LANDING_PAGE_SLUG_TAKEN`.
- Require a handle for a platform profile link, and explain `PROFILE_LINK_HANDLE_INVALID`.
- Handle `IMPORT_FILE_HAS_NO_FEEDS` when an uploaded feed list is empty.
- Handle `INVALID_URL` when a single source address is submitted, with the text for a bad address.
- Swift: poll pending analytics in the inline admin rows.

### Staff and MCP

- Swift and .NET still need to read `is_deleted` on list appeal `appellant`, detail
  `staff_context.appellant`, and `staff_context.original_decision.actor` so unnamed active
  accounts show the unnamed label instead of "Deleted user" (#10543).
- Swift and .NET still need to read `reporter_is_deleted`, `resolver_is_deleted`, and
  `community_ban_evasion.source_is_deleted` on staff report and community moderation-queue
  responses so unnamed active accounts show the unnamed label instead of "Deleted user" (#10543).
- Swift and .NET still need to read `user_is_deleted`, `creator_is_deleted`, and
  `revoker_is_deleted` on report-integrity penalty and annual review-due responses,
  `resolver_is_deleted` on report-integrity flag responses, and `is_deleted` on staff
  review-dispute `disputant` and `staff_context.disputant` objects so unnamed active accounts
  show the unnamed label instead of "Deleted user" (#10543).
- Swift and .NET still need to read `claimant_is_deleted` on topic-claim responses,
  `account_is_deleted` on copyright repeat-infringer account responses,
  `uploaded_by_is_deleted` on copyright staydown match responses, and `author_is_deleted` on
  user moderator note responses so unnamed active accounts show the unnamed label instead of
  "Deleted user" (#10543).
- Swift and .NET still need to show plain-text excerpts on community and staff report cards
  and link to the full comment or post when the excerpt is truncated.
- Swift and .NET need to use `preview.declared_language` and `preview.lingua_rs_detected_language`
  for the excerpt independently of the title.

- Show and filter report clusters by `about_community_moderator`.
- Finish the copyright AI review flows
  ([clients #397](https://github.com/vouchington/vouchington-clients/issues/397)).
- Add staff screens for Stripe purchase collision reviews, embedding calibration, and the classifier
  list.
- Create a first classifier or data-request partition split, and show its status.
- Reach per-option parity with the MCP catalog
  ([clients #398](https://github.com/vouchington/vouchington-clients/issues/398)).

## Surfaces with no native screen

These are web-only, API-only, or browser-only by decision. A change to one needs no client issue.

- The public community directory at `/explore/communities` and the sidebar nudge cards.
- Admin eval sets, prompt comparison, and threshold calibration.
- Stuck refund resolution and membership history.
- Referral program validation management.
- External vote-weight multipliers, which a machine writes and no client shows.
- AI run status in the staff copyright queues.
- Device-bound browser sessions and OAuth consent. Native apps open the authorization URL in a
  browser.

## Rules for every client

- **Paging:** continue while `has_next_page` is true, even after a short or empty page. A cursor
  works only with the query, sort, and range that produced it. See
  [Cross-Surface Cursor Pagination](../overview/architecture/pagination.md).
- **Capped counts:** show a capped or minimum count as "N+" from translated copy. Never add or
  compare such counts, and never sum the counts of separate pages.
- **Errors:** choose the text from the error code, not from the server's message. Do not retry an
  unchanged request that a limit refused.
- **Bot challenges:** after a server-directed challenge, retry the unchanged request once. Do not
  answer a second challenge, and do not resend a mutation whose outcome is unknown.
- **Names:** show a username, title, or hostname, never a raw ID. When an account has no username,
  say it was deleted only if the response says so.
- **Anonymous authors:** only administrators and the author may learn who wrote an anonymous post.
  Appeals, warnings, and moderation history can return null account, case, and report IDs to other
  viewers, so accept null and show an anonymous label.
- **Accepted work is not finished work:** a queued AI review, topic merge, feed import, or deletion
  answers before it is done. Follow the exact run or operation it returned, and never send the
  request again to learn the outcome. When it returns neither, as RSS feed deletion does, do not
  poll the item to track progress. A client timeout or a missing run is not a failure.
- **Fresh authentication:** a proof works once, for one action, on the device and session that
  asked for it. On `MFA_REAUTH_REQUIRED`, prompt again and keep what the person typed. If the
  connection drops while an API key is being created, say that a key may exist and read the list
  again.
- **Review what was seen:** send back the opaque `review_version` when approving or rejecting a
  community post. If the post changed, reload it and ask the moderator to look again.
- **Dynamic config:** after `DYNAMIC_CONFIG_SAVED_NOT_APPLIED` the value is saved. Read the
  namespace again; do not save again.
- **Playback position:** use one in-memory session ID per player, and raise `sequence` before
  queueing each report, so a late report cannot undo a newer one.
- **Private notes:** staff text sent as `private_note` is hidden from the author. Label the field
  that way.
