import { communityName, planLabel, roleOf, simpleBody } from './render-notification-body.mts'
import { digestBody } from './render-notification-digest.mts'
import { referralSignupText } from './render-notification-referral.mts'
import type {
  NotificationText,
  NotificationTranslate,
  Source,
} from './render-notification-types.mts'
import type { NotificationHydration } from './types.mts'

export type { NotificationText, NotificationTranslate }

const PREFIX = 'notifications.kind.'
const POST_TYPES = new Set(['review', 'discussion', 'experience', 'link'])

/** Kinds rendered by `fixedTitle` and `simpleBody`. */
const FIXED_COPY_KINDS = [
  'post_removed',
  'post_proof_requested',
  'referral_click',
  'report_reviewed',
  'critical_moderation_alert',
  'review_dispute_resolved',
  'review_actioned_removed',
  'review_actioned_note',
  'moderation_appeal_resolved',
  'direct_message',
  'modmail',
  'household_invitation',
  'copyright_claimant_receipt',
  'copyright_status_update',
  'copyright_poster_restriction_notice',
  'copyright_poster_review_notice',
  'copyright_poster_restoration_notice',
  'copyright_owner_information_notice',
  'copyright_claimant_decision_notice',
  'copyright_redress_decision_notice',
] as const satisfies readonly Source['kind'][]
type FixedCopyKind = (typeof FIXED_COPY_KINDS)[number]
const FIXED_COPY = new Set<string>(FIXED_COPY_KINDS)
const hasFixedCopy = (kind: Source['kind']): kind is FixedCopyKind => FIXED_COPY.has(kind)

function warningTitle(
  t: NotificationTranslate,
  notification: Source,
  hydration: NotificationHydration,
): string {
  const id = notification.community_id
  const name = id && hydration.communities[id]?.name
  return name
    ? t(`${PREFIX}user_warning.titleWithCommunity`, { community: name })
    : t(`${PREFIX}user_warning.title`)
}

function fixedTitle(kind: FixedCopyKind, notification: Source) {
  if (kind === 'post_removed') {
    if (notification.target_intent === 'notifications_inbox') return 'post_removed.comment'
    if (notification.target_path === '/my/notifications') return 'post_removed.deleted'
  }
  return `${kind}.title`
}

/** Renders a notification's localized title and body from its kind, params and hydrated facts. */
export function renderNotificationText(
  t: NotificationTranslate,
  notification: Source,
  hydration: NotificationHydration,
): NotificationText {
  const { kind } = notification
  const feedItem = notification.rss_feed_item_id
    ? hydration.rss_feed_items[notification.rss_feed_item_id]
    : undefined
  const community = communityName(t, notification, hydration)
  const owned = (id: string | null) => (id ? (hydration.public_texts[id] ?? '') : '')
  const withUser = (base: string, id: string | null | undefined) => {
    const username = id ? hydration.actors[id]?.username : undefined
    return username ? t(`${base}.byUser`, { username }) : t(`${base}.anonymous`)
  }
  const tk = (suffix: string, parameters?: Record<string, string | number>) =>
    t(`${PREFIX}${suffix}`, parameters)

  if (hasFixedCopy(kind))
    return {
      title: tk(fixedTitle(kind, notification)),
      body: simpleBody(t, notification, hydration, owned),
    }

  switch (kind) {
    case 'community_invitation':
      return { title: communityInvitationTitle(t, notification.params), body: '' }
    case 'post_new':
    case 'post_manual_send':
    case 'post_reply':
      return postText(kind, notification, hydration, withUser)
    case 'rss_item_new':
      return {
        title: tk('rss_item_new.title', {
          feedName: feedItem?.feed_name ?? tk('rss_item_new.fallbackFeed'),
        }),
        body: feedItem?.snippet ?? '',
      }
    case 'rss_item_manual_send':
      return {
        title: withUser(`${PREFIX}rss_item_manual_send`, notification.sent_by_id),
        body: feedItem?.snippet ?? '',
      }
    case 'follow':
    case 'follow_referral_signup':
      return { title: withUser(`${PREFIX}${kind}`, notification.actor_user_id), body: '' }
    case 'referral_signup':
      return referralSignupText(t, notification, base => withUser(base, notification.actor_user_id))
    case 'community_application_approved':
      return {
        title: tk(`${kind}.title`, { community }),
        body: tk(`${kind}.body`, { community }),
      }
    case 'community_application_rejected': {
      const reason = owned(notification.community_application_id)
      return {
        title: tk(`${kind}.title`, { community }),
        body: reason ? tk(`${kind}.bodyWithReason`, { reason }) : tk(`${kind}.body`, { community }),
      }
    }
    case 'user_warning':
      return {
        title: warningTitle(t, notification, hydration),
        body: simpleBody(t, notification, hydration, owned),
      }
    case 'community_ban':
      return { title: tk(`${kind}.title`, { community }), body: tk(`${kind}.body`) }
    case 'community_role_changed':
      return {
        title: tk(`${kind}.title`, { community }),
        body: tk(`${kind}.body`, {
          from: tk(`role.${roleOf(notification.params.from_role)}`),
          to: tk(`role.${roleOf(notification.params.to_role)}`),
        }),
      }
    case 'community_ownership_received':
    case 'community_ownership_transferred_away':
      return { title: tk(`${kind}.title`, { community }), body: tk(`${kind}.body`, { community }) }
    case 'community_activity_digest':
      return { title: tk(`${kind}.title`), body: digestBody(t, notification, hydration) }
    case 'membership_duplicate_cancelled':
      return {
        title: tk(`${kind}.title`),
        body: tk(`${kind}.body`, { plan: planLabel(notification.params.plan) }),
      }
  }
}

function postText(
  kind: 'post_new' | 'post_manual_send' | 'post_reply',
  notification: Source,
  hydration: NotificationHydration,
  withUser: (base: string, id: string | null | undefined) => string,
): NotificationText {
  const post = notification.post_id ? hydration.posts[notification.post_id] : undefined
  const actorId = kind === 'post_manual_send' ? notification.sent_by_id : post?.actor_user_id
  const postType = post && POST_TYPES.has(post.post_type) ? post.post_type : 'other'
  const key = kind === 'post_reply' ? kind : `${kind}.${postType}`
  return { title: withUser(`${PREFIX}${key}`, actorId), body: post?.snippet ?? '' }
}

function communityInvitationTitle(
  t: NotificationTranslate,
  { community, username }: Source['params'],
) {
  if (typeof username !== 'string' || typeof community !== 'string')
    return t('notifications.kind.community_invitation.fallback')
  return t('notifications.kind.community_invitation.title', { community, username })
}
