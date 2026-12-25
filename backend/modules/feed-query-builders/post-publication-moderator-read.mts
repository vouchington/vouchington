import sql, { type SQLStatement } from 'sql-template-strings'
import { buildActiveCommunityMemberClause } from './active-community-member.mts'
import { buildOwnPostApprovalClause } from './post-publication-approval-clause.mts'
import { buildPostAccessEligibilityFilter } from './post-publication-access.mts'
import type { DirectPostEligibilityOptions } from './post-publication-eligibility.mts'
import { blockedAsSexualMinorsSql } from './post-publication-sexual-minors.mts'

/**
 * A root post its community rejected or removed, read by an active owner or moderator of that
 * community who did not write it. Nothing platform staff decided on the review, and no post
 * blocked as sexual content involving minors, is opened this way. The clearance conditions of the
 * access rule still apply.
 */
function buildModeratorRemovedPostClause(
  candidateAlias: string,
  rootAlias: string,
  currentUserId: string,
): SQLStatement {
  return sql`(`
    .append(`${candidateAlias}.id = ${rootAlias}.id`)
    .append(
      sql` AND (publication_review.rejected_at IS NOT NULL OR publication_review.unpublished_at IS NOT NULL)
      AND publication_review.platform_override_at IS NULL
      AND `,
    )
    .append(`${rootAlias}.created_by_id`)
    .append(sql` IS DISTINCT FROM ${currentUserId}
      AND EXISTS (
        SELECT 1
        FROM community_members member
        WHERE member.community_id = publication_community.id
          AND member.user_id = ${currentUserId}
          AND member.role IN ('owner', 'moderator')
          AND `)
    .append(buildActiveCommunityMemberClause())
    .append(sql`
      )
      AND NOT `)
    .append(blockedAsSexualMinorsSql(rootAlias))
    .append(sql`)`)
}

/**
 * The direct-reader predicate, plus a post a community rejected or removed for that community's
 * moderators (`buildModeratorRemovedPostClause`), and with `includeOwnUnapproved` the viewer's own
 * unpublished post too. Only for reading that one post, never for lists, writes or interactions.
 */
export function buildModeratorReadPostEligibilityFilter(
  candidateAlias: string,
  rootAlias: string,
  options: DirectPostEligibilityOptions & {
    currentUserId: string
    includeOwnUnapproved: boolean
  },
): SQLStatement {
  const { currentUserId } = options
  return buildPostAccessEligibilityFilter(
    candidateAlias,
    rootAlias,
    { ...options, requireActiveCommunity: false },
    options.includeOwnUnapproved
      ? buildOwnPostApprovalClause(candidateAlias, rootAlias, currentUserId)
      : undefined,
    buildModeratorRemovedPostClause(candidateAlias, rootAlias, currentUserId),
  )
}
