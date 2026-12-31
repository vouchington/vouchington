import { getNotificationTargetPath } from '@services/notifications/shared'
import type { PushSubscriptionRow } from './push-intent-results.mts'

// Reserve 103 bytes of the 4096-byte Web Push record for aes128gcm framing and authentication.
const PUSH_PLAINTEXT_BYTES = 3_993

export type PushPayloadNotification = {
  id: string
  user_id: string
  unread_count_observed_at_us: number
  unread_count: number
  unread_count_capped: boolean
  entity_type: Parameters<typeof getNotificationTargetPath>[1]
  title: string
  body: string
  target_path: string | null
  target_entity: unknown
  target_intent: string | null
  community_slug: string | null
}

export function buildNotificationPushPayload(
  notification: PushPayloadNotification,
  subscription: Pick<PushSubscriptionRow, 'endpoint' | 'id'>,
): string {
  const structured = notification.target_entity !== null || notification.target_intent !== null
  const isHousehold = isHouseholdEntity(notification.target_entity)
  const targetIntent =
    notification.target_intent ??
    (notification.target_entity && !notification.community_slug && !isHousehold
      ? 'notifications_inbox'
      : notification.entity_type === 'community_application_received'
        ? 'community_applications'
        : null)
  const targetEntity =
    notification.target_entity && notification.community_slug
      ? { ...(notification.target_entity as object), slug: notification.community_slug }
      : notification.target_entity
  const url = structured
    ? getStructuredPushFallbackUrl(targetIntent, targetEntity)
    : getNotificationTargetPath(notification.id, notification.entity_type, notification.target_path)
  const payload = {
    title: notification.title,
    body: notification.body,
    notification_id: notification.id,
    user_id: notification.user_id,
    unread_count_observed_at_us: notification.unread_count_observed_at_us,
    unread_count: notification.unread_count,
    unread_count_capped: notification.unread_count_capped,
    target_intent: targetIntent,
    ...(targetEntity ? { target_entity: targetEntity } : {}),
    url,
    web_push_endpoint: subscription.endpoint,
    web_push_subscription_id: subscription.id,
  }
  const serialized = JSON.stringify(payload)
  if (Buffer.byteLength(serialized) <= PUSH_PLAINTEXT_BYTES) return serialized

  // Include the destination and subscription in the budget. Only shorten the push preview.
  let body = ''
  let remaining = PUSH_PLAINTEXT_BYTES - Buffer.byteLength(JSON.stringify({ ...payload, body }))
  for (const character of payload.body) {
    remaining -= Buffer.byteLength(JSON.stringify(character)) - 2
    if (remaining < 0) break
    body += character
  }
  return JSON.stringify({ ...payload, body })
}

function getStructuredPushFallbackUrl(targetIntent: string | null, targetEntity: unknown) {
  if (targetIntent === 'notifications_inbox') return '/my/notifications'
  if (isHouseholdEntity(targetEntity)) return '/my/household'
  if (
    typeof targetEntity === 'object' &&
    targetEntity !== null &&
    '__entity_type' in targetEntity &&
    targetEntity.__entity_type === 'community' &&
    'slug' in targetEntity &&
    typeof targetEntity.slug === 'string'
  ) {
    const community = `/communities/${encodeURIComponent(targetEntity.slug)}`
    return targetIntent === 'community_applications'
      ? `${community}/settings/applications`
      : community
  }
  return '/'
}

function isHouseholdEntity(entity: unknown) {
  return (
    typeof entity === 'object' &&
    entity !== null &&
    '__entity_type' in entity &&
    entity.__entity_type === 'household'
  )
}
