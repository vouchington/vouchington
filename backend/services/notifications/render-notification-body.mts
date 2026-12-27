import { getSiteUrl } from '@modules/utils'
import type { NotificationTranslate, Source } from './render-notification-types.mts'
import type { NotificationHydration } from './types.mts'

const PREFIX = 'notifications.kind.'
const SIMPLE_BODIES = new Set([
  'post_proof_requested',
  'report_reviewed',
  'review_actioned_removed',
  'review_actioned_note',
  'user_warning',
  'household_invitation',
  'copyright_claimant_receipt',
  'copyright_status_update',
  'copyright_poster_restriction_notice',
  'copyright_poster_review_notice',
  'copyright_poster_restoration_notice',
  'copyright_owner_information_notice',
  'copyright_redress_decision_notice',
])

export function removalText(t: NotificationTranslate, notification: Source, community: string) {
  const body = notification.community_id ? community : ''
  if (notification.target_intent === 'notifications_inbox')
    return { title: t(`${PREFIX}post_removed.comment`), body }
  if (notification.target_path === '/my/notifications')
    return { title: t(`${PREFIX}post_removed.deleted`), body }
  return { title: t(`${PREFIX}post_removed.title`), body }
}

export function simpleBody(
  t: NotificationTranslate,
  notification: Source,
  hydration: NotificationHydration,
  owned: (id: string | null) => string,
): string {
  const { kind } = notification
  const tk = (suffix: string, parameters?: Record<string, string | number>) =>
    t(`${PREFIX}${suffix}`, parameters)
  if (kind === 'review_dispute_resolved') return owned(notification.review_dispute_id)
  if (kind === 'moderation_appeal_resolved') return owned(notification.moderation_appeal_id)
  if (kind === 'user_warning') {
    return owned(notification.user_warning_id) || tk('user_warning.body')
  }
  const summary = owned(notification.copyright_notice_delivery_work_item_id)
  if (kind.startsWith('copyright_')) {
    const fallback =
      kind === 'copyright_claimant_decision_notice'
        ? decisionFallback(t, notification, hydration)
        : tk(`${kind}.body`)
    const body = summary || fallback
    return notification.params.ai_assisted === true
      ? `${body}\n\n${tk('copyright_ai_assisted')}`
      : body
  }
  return SIMPLE_BODIES.has(kind) ? tk(`${kind}.body`) : ''
}

export function roleOf(role: unknown): 'owner' | 'moderator' | 'member' {
  return role === 'owner' || role === 'moderator' ? role : 'member'
}

export function communityName(
  t: NotificationTranslate,
  notification: Source,
  hydration: NotificationHydration,
): string {
  const id = notification.community_id
  return (id ? hydration.communities[id]?.name : null) ?? t(`${PREFIX}fallbackCommunity`)
}

export function planLabel(plan: unknown): 'Plus' | 'Pro' {
  return plan === 'pro' ? 'Pro' : 'Plus'
}

function decisionFallback(
  t: NotificationTranslate,
  notification: Source,
  hydration: NotificationHydration,
): string {
  const jurisdiction = notification.copyright_notice_id
    ? hydration.copyright_notices[notification.copyright_notice_id]?.jurisdiction
    : undefined
  const base = `${PREFIX}copyright_claimant_decision_notice.body`
  if (jurisdiction === 'us_dmca') {
    return t(`${base}.us`, {
      newNoticeUrl: getSiteUrl('/copyright/notices/new'),
      designatedAgentUrl: getSiteUrl('/copyright/designated-agent'),
    })
  }
  return t(jurisdiction === 'eu_dsa' ? `${base}.eu` : `${base}.other`)
}

export function communityInvitationTitle(
  t: NotificationTranslate,
  { community, username }: Source['params'],
) {
  if (typeof username !== 'string' || typeof community !== 'string')
    return t('notifications.kind.community_invitation.fallback')
  return t('notifications.kind.community_invitation.title', { community, username })
}
