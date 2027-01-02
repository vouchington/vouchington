# Privacy Settings

Users can control who sees their activity and profile data through granular audience-based privacy settings.

## Analytics

Global Privacy Control disables first-party analytics events and their recently viewed
updates. These events otherwise run independently of cookie consent. Google Tag Manager
waits for cookie consent.

Each page view, click, interaction and impression also records which app sent it: the
client, the platform (web, iOS, iPadOS, macOS, Android or Windows) and the app version.

When you follow an external RSS title, including a podcast or video, we record the
RSS item ID and link kind. We can use that ID to look up the URL and media type in
analytics. For an RSS article linked from a post or a Hacker News story or comment,
we record the item or post you clicked from and the destination kind and ID. Each
click includes your session ID and, when signed in, your user ID. We do not send
the raw destination URL with the click. The retention
policy covers 30 days for these clicks and 365 days for landing-page item clicks.
Production expiry requires Athena cleanup to be enabled.

We store the text of submitted searches and changed filter values (up to 500 characters
each) for 30 days with your session ID and, when signed in, your user ID. Search text
can contain personal details. We do not record text as you type. The same IDs and
30-day policy apply to article modal opens and closes and media playback starts.
Production expiry requires Athena cleanup to be enabled.

When an article, post, topic, source or community first appears in your viewport
in a public reading list, we record the list kind and its ID when available, the item
kind and ID, and its zero-based position across loaded pages. Each impression includes
your session ID and, when signed in, your user ID. The retention policy is 30 days.
Analytics expiry ([#1952](https://github.com/vouchington/vouchington/issues/1952))
is off. No analytics rows are deleted until it is enabled.

Only the originating signed-out session can read its [recently viewed lists](../../overview/architecture/reference-tier-3-backend-valkey-cache.md#recently-viewed).
At sign-in, that history moves to the account. Global Privacy Control also prevents
collection reads and the sign-in transfer. Shared HTML never includes a session’s lists.

## Always-Public Data

The following profile data is always public and cannot be restricted:

- Username
- Bio / profile description
- Profile links
- Profile image

## Privacy Audience Levels

| Level            | Who Can See                                 |
| ---------------- | ------------------------------------------- |
| Everyone         | All visitors (logged-in and logged-out)     |
| Logged-in Users  | Any authenticated user                      |
| Followers        | Users who follow the target user            |
| Mutual Followers | Users with a reciprocal follow relationship |
| Nobody           | Only the user themselves and admins         |

## Settings

| Setting                              | Default  | Description                                      |
| ------------------------------------ | -------- | ------------------------------------------------ |
| follows_visibility                   | everyone | Who can see your followed users                  |
| topic_follows_visibility             | everyone | Who can see your followed topics                 |
| rss_feed_follows_visibility          | everyone | Who can see your followed RSS feeds              |
| community_memberships_visibility     | everyone | Who can see your community memberships           |
| followers_visibility                 | everyone | Who can see your followers list                  |
| likes_visibility                     | everyone | Who can see your vouches/votes in follow-context |
| shares_visibility                    | everyone | Who can see what you shared with your followers  |
| cards_visibility                     | everyone | Who can see your cards                           |
| rewards_program_statuses_visibility  | everyone | Who can see your reward program statuses         |
| spending_categories_visibility       | nobody   | Who can see your spending categories             |
| default_post_broadcast               | everyone | Default audience for new posts                   |
| default_post_privacy                 | public   | Default privacy level for new posts              |
| should_receive_third_party_marketing | false    | Whether partner marketing use is allowed         |
| processing_restricted_at             | null     | Whether processing is restricted                 |

`cards_visibility`, `rewards_program_statuses_visibility`, and `spending_categories_visibility`
are stored settings. The current product has no public cards or reward-status read surface; those
surfaces remain owner/admin-only unless a separate product change adds public profile modules.

## Enforcement

- **Relation management**: Saves, hides, mutes, blocks, subscriptions, recommendation dismissals,
  proxy follows, proxy mutes, and recently viewed history are private to the owner and admins for
  viewing. Only the owner gets relation action buttons because relation mutations act on the
  signed-in user's own bookmarks.
- **Vouched links**: Only the signed-in owner can search their own list at `/my/urls/vouched`. Their profile lists the same links and public notes to viewers allowed by `likes_visibility`. Individual vouches still contribute to community counts and follow-context results, and the Community tab never shows who vouched or any note.
- **Follow-context (votes)**: Users with `likes_visibility` set to a restrictive level are excluded from follow-context vote results for unauthorized viewers. The same setting hides their link vouches and upvotes from the People I follow tab of web search
- **Follow-context (topic follows)**: Users with `topic_follows_visibility` set to a restrictive level are excluded from follow-context topic results for unauthorized viewers
- **RSS recommendations**: Friend and collaborative RSS recommendations use another account's followed
  feeds only when `rss_feed_follows_visibility` allows that viewer to see them. A soft-deleted account
  or an account with processing restricted is not a recommendation signal. Administrators still see
  hidden follows; processing restriction still applies.
- **Community memberships**: Community member rosters enforce each regular member's
  `community_memberships_visibility`. Owners and moderators remain visible to anyone who can view
  the community. Communities can also restrict regular roster rows with
  `member_roster_visibility`: `public`, `users`, `members`, or `moderators`.
- **Shares**: `shares_visibility` gates the profile's Shared tab and the Shared RSS feed. The history
  and the feed check the audience on the primary database on every read, and so does a signed-in
  viewer's tab count. Signed-out visitors get the tab from cached user metrics, which a settings
  change invalidates. A deleted or suspended account has no history for anyone. A viewer gets 404
  when the audience does not include them or when either side blocks the other; the owner and
  administrators pass the audience check. The RSS feed reads as a signed-out visitor and exists only
  for `everyone`.
  The history lists shares to all followers, never sends, and leaves out withdrawn or failed shares.
  Each viewer sees only items they can read now. When the sharer loses access, only they see an
  “Item unavailable” row with their note, the date and a Remove button. The API and MCP return
  the share ID for withdrawal and omit all source details. RSS and followers’ feeds never include
  unavailable rows. Retention bounds how far back the history goes
  (`profile_share_retention_days`, a
  [runtime setting](../../overview/architecture/dynamic-config.md)).
- **Notes on sends**: A note on something sent to followers is kept for at least 7 days, and after
  that while a recipient still has the notification. `follower_delivery_retention_days` sets that
  first window (default 7, from 7 to 90). When the system hides a notification, for example because
  the item stops being visible, the note is kept up to `pruned_send_note_retention_days` (default
  and maximum 90) from when it was hidden, so a restored notification still has it. Both are
  [runtime settings](../../overview/architecture/dynamic-config.md). A notification the recipient dismissed, or one belonging to a
  recipient who deleted their account, does not keep the note. The sender's account deletion erases
  their notes.
- **Post creation**: New posts default to the user's `default_post_broadcast` and `default_post_privacy` settings
- **Consent and processing controls**: `should_receive_third_party_marketing` is exported with account data and
  used as the marketing-consent source. `processing_restricted_at` preserves the user row while
  excluding the user from recommendation/search processing surfaces that honor processing
  restriction.
- **Denial response**: Unauthorized access returns 404 (not 403) to avoid confirming restricted content exists

## Admin Override

Administrators can always view all user content regardless of privacy settings.
