import { getNotificationsWorkLimit } from '@services/notifications/work-limits'
import { write } from '@data-stores/psql'
import {
  buildNotificationPostRecipientEligibilityFilter,
  buildPublicPostEligibilityFilter,
} from '@modules/feed-query-builders'
import { buildActiveCommunityMemberClause } from '@modules/feed-query-builders/active-community-member'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import sql from 'sql-template-strings'
import * as webpush from 'web-push'
import { hydrateNotifications } from '@services/notifications/hydrate-notifications'
import { notificationTranslator } from '@services/notifications/notification-translator'
import { renderNotificationText } from '@services/notifications/render-notification-text'
import type { PushPayloadNotification } from './push-payload.mts'
import {
  notificationPushDeliveryPolicy,
  type NotificationPushDeliveryPolicy,
} from './push-intent-delivery-policy.mts'
import { runNotificationPushDelivery } from './push-intent-delivery-runner.mts'
import { listPendingActivePushSubscriptions } from './push-intent-results.mts'
import {
  markNotificationPushIntentDelivered,
  markNotificationPushIntentSuppressed,
  releaseNotificationPushIntent,
  type NotificationPushIntent,
} from './push-intents.mts'

let isConfigured = false

type NotificationPushRow = PushPayloadNotification
type NotificationPushSource = Omit<
  PushPayloadNotification,
  'title' | 'body' | 'unread_count_capped'
> &
  Parameters<typeof renderNotificationText>[1] &
  Parameters<typeof hydrateNotifications>[1][number] & { ui_locale: string | null }

function ensureWebPushConfig() {
  if (isConfigured) return true
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY
  const privateKey = process.env.WEB_PUSH_PRIVATE_KEY
  const subject = process.env.WEB_PUSH_SUBJECT
  if (!publicKey || !privateKey || !subject) return false
  webpush.setVapidDetails(subject, publicKey, privateKey)
  isConfigured = true
  return true
}

/** Rechecks a claimed intent against the live notification and target content before sending. */
export async function deliverClaimedNotificationPushIntent(
  intent: NotificationPushIntent,
  policy: NotificationPushDeliveryPolicy = notificationPushDeliveryPolicy,
): Promise<{
  delivered: number
  suppressed: boolean
}> {
  if (!ensureWebPushConfig()) {
    await releaseNotificationPushIntent(intent)
    return { delivered: 0, suppressed: false }
  }
  const notification = await getEligibleNotification(intent)
  if (!notification) {
    await markNotificationPushIntentSuppressed(intent)
    return { delivered: 0, suppressed: true }
  }
  const pending = await listPendingActivePushSubscriptions(intent)
  if (pending.length === 0) {
    await markNotificationPushIntentDelivered(intent)
    return { delivered: 0, suppressed: false }
  }
  const run = await runNotificationPushDelivery({
    intent,
    pending,
    notification,
    policy,
  })
  if (run.fatalError) throw run.fatalError
  if (run.ownershipLost) return { delivered: 0, suppressed: false }
  const retryable =
    run.subscriptionStale || run.outcomes.some(result => result.kind === 'retryable_failure')
  const finalTransition = retryable
    ? releaseNotificationPushIntent
    : markNotificationPushIntentDelivered
  if (!(await finalTransition(intent))) return { delivered: 0, suppressed: false }
  if (retryable) {
    if (run.subscriptionStale) {
      throw new Error(
        `Web Push subscription generation changed during delivery for notification ${intent.notification_id}`,
      )
    }
    throw new Error(
      `Transient web push delivery failure for notification ${intent.notification_id}`,
    )
  }
  return {
    delivered: run.outcomes.filter(result => result.kind === 'delivered').length,
    suppressed: false,
  }
}

async function getEligibleNotification(
  intent: NotificationPushIntent,
): Promise<NotificationPushRow | undefined> {
  const cap = getNotificationsWorkLimit('unread_count_cap')
  const query = sql`/* getEligibleNotificationPushIntent */
    SELECT n.id, n.user_id, n.entity_type, n.kind,
      COALESCE(fn_community_invitation_names(n.user_id, n.community_invite_id), n.params) AS params,
      n.post_id, n.top_post_id,
      n.rss_feed_item_id, n.actor_user_id, n.sent_by_id, n.community_id, n.community_application_id,
      n.review_dispute_id, n.moderation_appeal_id, n.user_warning_id, n.copyright_notice_id,
      n.copyright_notice_delivery_work_item_id, n.target_path,
      fn_notification_target_entity(n.entity_type, n.community_id, n.household_id) AS target_entity,
      n.target_intent, recipient.ui_locale,
      (EXTRACT(EPOCH FROM statement_timestamp()) * 1000000)::float8 AS unread_count_observed_at_us,
      (SELECT COUNT(*)::int FROM (
        SELECT 1 FROM notifications
        WHERE user_id = ${intent.user_id} AND deleted_at IS NULL AND read_at IS NULL
          AND (community_invite_id IS NULL OR fn_community_invitation_names(user_id, community_invite_id) IS NOT NULL)
        LIMIT ${cap + 1}
      ) AS bounded_unread) AS unread_count,
      (SELECT c.slug FROM communities c WHERE c.id = n.community_id AND c.deleted_at IS NULL
        AND (c.visibility = 'public' OR EXISTS (SELECT 1 FROM community_members member
          WHERE member.community_id = c.id AND member.user_id = n.user_id AND `
  query.append(buildActiveCommunityMemberClause()).append(sql`
        ))) AS community_slug
    FROM notifications n
    JOIN users recipient ON recipient.id = n.user_id
    LEFT JOIN posts candidate_post ON candidate_post.id = n.publication_post_id
    LEFT JOIN posts root_post ON root_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
    WHERE n.user_id = ${intent.user_id} AND n.id = ${intent.notification_id} AND n.deleted_at IS NULL
      AND (n.community_invite_id IS NULL OR fn_community_invitation_names(n.user_id, n.community_invite_id) IS NOT NULL)
      AND (n.entity_type <> 'post'
        OR n.kind = 'post_removed'
        OR (candidate_post.id IS NOT NULL AND (
          (n.delivery_type = 'manual_send' AND `)
  query
    .append(
      buildPublicPostEligibilityFilter('candidate_post', 'root_post', {
        includeRegisteredAudience: true,
      }),
    )
    .append(sql`) OR (n.delivery_type <> 'manual_send' AND `)
    .append(
      buildNotificationPostRecipientEligibilityFilter(
        'candidate_post',
        'root_post',
        intent.user_id,
      ),
    ).append(sql`))
        ))
      AND (n.entity_type <> 'household_invitation' OR EXISTS (
        SELECT 1 FROM household_invitations invitation
        JOIN households household ON household.id = invitation.household_id
        WHERE invitation.id = n.household_invitation_id
          AND invitation.accepted_at IS NULL
          AND invitation.declined_at IS NULL
          AND invitation.revoked_at IS NULL
      ))
      AND (n.entity_type <> 'rss_feed_item' OR (n.publication_rss_feed_item_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM rss_feed_items item WHERE item.id = n.publication_rss_feed_item_id
          AND item.deleted_at IS NULL AND `)
  query.append(itemHasDiscoverableSourceSql('item.id')).append(sql`
      )))`)
  const { rows } = await write<NotificationPushSource>(query)
  const row = rows[0]
  if (!row) return undefined
  const hydration = await hydrateNotifications(row.user_id, [row])
  const { title, body } = renderNotificationText(
    notificationTranslator(row.ui_locale),
    row,
    hydration,
  )
  return {
    ...row,
    title,
    body,
    unread_count: Math.min(row.unread_count, cap),
    unread_count_capped: row.unread_count > cap,
  }
}
