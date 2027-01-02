import type {
  PrivateUser,
  UserMetrics,
  UserPrivacyAudience,
  UserPrivacySettings,
} from '@services/users/types'
import { currentUserCanViewUserContent } from '@services/users/authorization'
import { getUserPrivacySettings } from '@services/users/privacy'

export type CollectionSettings = Pick<
  UserPrivacySettings,
  | 'likes_visibility'
  | 'follows_visibility'
  | 'followers_visibility'
  | 'topic_follows_visibility'
  | 'rss_feed_follows_visibility'
  | 'community_memberships_visibility'
>

export async function getMetricsCollectionVisibility(
  currentUser: PrivateUser | undefined,
  targetUserId: string,
  collectionSettings?: CollectionSettings,
): Promise<Omit<UserMetrics['lists_visible'], 'shares'>> {
  const settings = collectionSettings ?? (await getUserPrivacySettings(targetUserId))
  const viewer = currentUser ?? null
  // Lists often share an audience, and a follower audience costs a query, so check each one once.
  const checks = new Map<UserPrivacyAudience, Promise<boolean>>()
  function canView(audience: UserPrivacyAudience): Promise<boolean> {
    const existing = checks.get(audience)
    if (existing) return existing
    const check = currentUserCanViewUserContent(viewer, targetUserId, audience)
    checks.set(audience, check)
    return check
  }
  const [
    vouched_links,
    users_following,
    users_followers,
    topics_following,
    rss_feeds_following,
    communities_member,
  ] = await Promise.all([
    canView(settings.likes_visibility),
    canView(settings.follows_visibility),
    canView(settings.followers_visibility),
    canView(settings.topic_follows_visibility),
    canView(settings.rss_feed_follows_visibility),
    canView(settings.community_memberships_visibility),
  ])
  return {
    vouched_links,
    users_following,
    users_followers,
    topics_following,
    rss_feeds_following,
    communities_member,
  }
}
