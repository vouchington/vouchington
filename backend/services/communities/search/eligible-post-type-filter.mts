import { noActiveCommunityViewerBanSql } from '@modules/feed-query-builders/community-contribution'
import { assertNever } from '@modules/utils/assert-never'
import assert from 'http-assert'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { PrivateUser } from '@services/users/types'
import { isAdminUser } from '@services/users/authorization'
import type { CommunityRootPostType } from '../post-type-settings.mts'

export function appendEligiblePostTypeFilter(
  searchQuery: SQLStatement,
  currentUser: PrivateUser | null | undefined,
  eligiblePostType: CommunityRootPostType | undefined,
): void {
  if (!eligiblePostType) return
  assert(currentUser, 401, 'Unauthorized')
  const currentUserIsAdmin = isAdminUser(currentUser)
  searchQuery.append(sql`
    AND c.archived_at IS NULL
    AND (
      (${currentUserIsAdmin} AND c.visibility = 'public')
      OR EXISTS (
        SELECT 1 FROM community_members cm
        WHERE cm.community_id = c.id
          AND cm.user_id = ${currentUser.id}
          AND cm.removed_at IS NULL
      )
    )`)
  searchQuery
    .append(sql` AND (c.visibility = 'public' OR `)
    .append(noActiveCommunityViewerBanSql(currentUser.id))
    .append(sql`)`)
  searchQuery.append(postTypeAllowanceFilter(eligiblePostType))
}

function postTypeAllowanceFilter(eligiblePostType: CommunityRootPostType): SQLStatement {
  switch (eligiblePostType) {
    case 'review':
      return sql` AND c.should_allow_review_posts = TRUE`
    case 'experience':
      return sql` AND c.should_allow_experience_posts = TRUE`
    case 'discussion':
      return sql``
    default:
      return assertNever(eligiblePostType, 'Unknown eligible post type')
  }
}
