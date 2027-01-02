import { read } from '@data-stores/psql'
import createError from 'http-errors'
import type {
  PrivateUser,
  UserMetrics,
  UserPrivacyAudience,
  UserPrivacySettings,
} from '@services/users/types'
import { currentUserCanViewUserContent } from '@services/users/authorization'

export type CollectionSettings = Pick<
  UserPrivacySettings,
  | 'likes_visibility'
  | 'follows_visibility'
  | 'followers_visibility'
  | 'topic_follows_visibility'
  | 'rss_feed_follows_visibility'
  | 'community_memberships_visibility'
>

type ViewerSettings = CollectionSettings & { follows: boolean; followedBy: boolean }

export async function getMetricsCollectionVisibility(
  currentUser: PrivateUser,
  targetUserId: string,
): Promise<Omit<UserMetrics['lists_visible'], 'shares'>> {
  const { rows } = await read<ViewerSettings>(
    `/* getMetricsCollectionVisibility */
    SELECT likes_visibility, follows_visibility, followers_visibility, topic_follows_visibility,
      rss_feed_follows_visibility, community_memberships_visibility,
      EXISTS (
        SELECT 1 FROM relation__user__follow__user
        WHERE subject_id = $1 AND object_id = users.id AND deleted_at IS NULL
      ) AS follows,
      EXISTS (
        SELECT 1 FROM relation__user__follow__user
        WHERE subject_id = users.id AND object_id = $1 AND deleted_at IS NULL
      ) AS "followedBy"
    FROM users WHERE id = $2 AND deleted_at IS NULL
  `,
    [currentUser.id, targetUserId],
  )
  const settings = rows[0]
  if (!settings) throw createError(404, 'User not found')
  return collectionVisibility(currentUser, targetUserId, settings)
}

export async function collectionVisibility(
  currentUser: PrivateUser | null,
  targetUserId: string,
  settings: CollectionSettings | ViewerSettings,
): Promise<Omit<UserMetrics['lists_visible'], 'shares'>> {
  const edges = 'follows' in settings ? settings : undefined
  function canView(audience: UserPrivacyAudience) {
    return currentUserCanViewUserContent(currentUser, targetUserId, audience, edges)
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
