# Notifications

## Inbox

- Logged-in users have a top-right inbox button in the top bar
- The badge shows the unread count up to the configured cap. Above it, the badge shows a plus
  (for example, `99+`) and the accessible name says “99 or more unread”.
- Unread notifications are the only browser poll. One visible signed-in tab holds a Web Lock and
  shares counts over BroadcastChannel. Without Web Locks each visible tab polls independently.
  Returning to a visible tab refreshes once. Each request has a ten-second timeout.
- The summary returns `poll_interval_seconds` from `notifications-work-config.unread_poll_interval_seconds`
  (default 60 seconds, minimum 30). The next delay starts after the request settles. With push enabled
  the worker sends counts directly and the delay increases fivefold.
- The inbox dropdown previews the newest unread notifications
- The dropdown includes `Mark all as read`
- Mark all as read reports how many notifications the request changed and whether older unread
  notifications remain; REST and MCP use the same count and `has_more` meaning. Background jobs
  continue large backlogs, while notifications arriving afterward stay unread. If queued work is
  lost, unread rows remain visible and another mark-all request resumes progress. The web inbox
  offers a read-state refresh after a partial result and revalidates on return to the tab without
  polling.
- The dropdown links to `/my/notifications`

## Notification Behavior

- Clicking a notification marks it as read before navigation. A suspended account still navigates
  (the redirect-target request returns the same target) but its read state is not recorded.
- Web, Swift, and .NET resolve structured `target_entity` references before the legacy nullable
  `target_path`. Community targets use the response's minimal `{ id, slug, name }` community
  sidecar; inaccessible/missing targets fall back to `/my/notifications`.
- A stored `target_path` names a user or community by id, never by username or slug: both can change
  after the notification is sent, and a user may have no username.
- `target_intent: notifications_inbox` routes directly to `/my/notifications`.
- Native clients must resolve `/notification-redirect?notification_id=...` placeholders through
  `GET /api/v1/my/notifications/:id/redirect-target` before routing; RSS item notifications use
  this server-side bouncer instead of exposing the final article target in `target_path`; resolved
  `http`/`https` targets open in the platform browser instead of native app routing
- Users can delete notifications
- Deletions happen asynchronously
- The same entity should only appear once per delivery type or event in a user's notifications
- Read notifications must not be removed by later reconciliation
- Manual follower sends are separate event deliveries and may coexist with subscription-driven notifications for the same entity
- Reporter review notifications are one-per-report events and use generic copy; they do not expose the reported target, reporter note, moderator identity, or an appeal CTA. They persist `target_intent: notifications_inbox` rather than a content `target_path`.
- A private community application creates an inbox notice for its active owners and moderators,
  excluding the applicant and reviewers who pause digests during an active vacation. It names
  the community and opens its applications page. Each reviewer gets at most one unread notice
  per community. Reading or deleting it allows a new notice on the next application.
  After the application commits, each new notice is queued for browser push to reviewers who
  enabled it. Grouped applications send no additional push. If enqueueing fails, the application
  still succeeds and the five-minute recovery sweep retries delivery.
- Community application decisions, role changes, and ownership transfers are durable event-keyed
  rows; ownership transfer notifies both the previous and new owner.
- A weekly job creates at most one combined previous-week community activity digest per
  eligible owner/moderator. Pending applications alone qualify as activity. Communities without qualifying activity do not contribute.
- Active vacation suppression is per community and independent from the vacation dates; when
  enabled it suppresses both the weekly in-app digest contribution and moderation-summary email.

## Notification Preferences

- `/my/notification-settings` opens notification preferences directly. Native clients focus or
  select the Notifications section instead of opening generic settings at the top.
- Preferences cover engagement email, news digest frequency, moderation email enablement,
  moderation cadence, moderation days, moderation time, moderation timezone, and community digest
  frequency.
- Moderation schedule fields render only while moderation email is enabled. Day controls render only
  for the selected-days cadence, and the user cannot deselect the final selected day.
- An unset moderation timezone initializes to the device's valid IANA timezone and persists that
  value once. If detection does not produce a valid IANA identifier, the UI falls back to
  `America/Los_Angeles` without persisting it. A saved valid value, including `UTC`, is never
  overwritten.
- Each mutation PATCHes one field. While that field is pending, only its duplicate submissions are
  disabled; other fields remain independently mutable. Success reconciles that field from the
  server response, while failure rolls back only that field to its last saved value. A stale load or
  mutation response must not overwrite a newer field mutation.
- Weekday edits include the last saved weekday array as `expected_moderation_email_days_of_week`.
  The server compares that snapshot in the write. On a mismatch it rejects the entire PATCH
  with HTTP 409. The editor explains the conflict and refreshes the controls without retrying
  the rejected edit or discarding unrelated drafts. The user can retry with the current days.
- The notification inbox exposes a Settings action that reaches this same preference state without
  duplicating its model.
- Native route activation moves accessibility focus to the notification-settings heading and emits
  the localized route announcement once per activation.

## Subscription Sources

- Subscribing to a post notifies for all new direct child comments/posts
- Subscribing to an RSS feed notifies for all new RSS feed items from that source
- Subscribing to a user notifies for new posts by that user
- Topic subscriptions are split:
  - `subscribe_posts` for topic posts
  - `subscribe_rss_feed_items` for topic RSS feed items
- Users automatically subscribe to their own posts and comments

## Subscription Controls

- Post detail pages expose a subscribe action for replies
- User profile headers expose both `Follow` and `Subscribe to Posts`
- Topic headers expose `Follow`

## Manual Send Controls

- Post cards, post detail pages, and news item cards expose `Send to followers` for eligible non-owner content
- The send modal defaults to `All followers`
- Users can switch to `Selected followers`; the picker searches current followers on the server by username prefix, discards superseded query and cursor responses, and appends de-duplicated cursor pages through its `Load more` control
- A manual send can target a bounded set of distinct selected followers
- Sending to people who do not currently follow the sender is disallowed
- Send actions queue chunked notification fanout only for followers who existed at send time

## Reconciliation Rules

- Tags and topic matches can arrive asynchronously, so notifications must be debounced and rechecked
- Flagged posts should not notify users
- Deleted posts should not notify users
- Deleted RSS feed items should not notify users
- Unsubscribing stops future entity notifications only; entities created while subscribed may still
  notify if reconciliation runs after unsubscribe
- Unread notifications may be removed later if the entity becomes invalid because of moderation, deletion, or topic/tag drift

## Push Notifications

- Push notifications are optional and enabled from `/my/notifications`
- Ordinary subscribe actions do not prompt for browser notification permission
- Browser push uses a service worker and the Push API
- Push settings should allow revoking existing browser subscriptions
- Manual follower sends use the same browser push delivery pipeline as ordinary notifications
- Moderation report review notifications use the same browser push delivery pipeline when push is enabled
