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
 * A waiting post its community rejected, read by its author when it was not rejected by the
 * platform, removed, overridden by platform staff, or blocked as sexual content involving minors.
 */
function buildOwnRejectedPostClause(
  candidateAlias: string,
  rootAlias: string,
  currentUserId: string,
): SQLStatement {
  return sql`(`
    .append(`${candidateAlias}.id = ${rootAlias}.id`)
    .append(` AND ${rootAlias}.rejected_at IS NULL`)
    .append(` AND ${rootAlias}.created_by_id = `)
    .append(sql`${currentUserId}
      AND publication_review.rejected_at IS NOT NULL
      AND publication_review.unpublished_at IS NULL
      AND publication_review.platform_override_at IS NULL
      AND NOT `)
    .append(blockedAsSexualMinorsSql(rootAlias))
    .append(sql`)`)
}

/**
 * The direct-reader predicate, plus a post a community rejected or removed for that community's
 * moderators (`buildModeratorRemovedPostClause`), and with `includeOwnUnapproved` the viewer's own
 * unpublished or community-rejected post too. Only for reading that one post, never for lists,
 * writes or interactions.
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
  const moderatorRemoved = buildModeratorRemovedPostClause(candidateAlias, rootAlias, currentUserId)
  const removedReview = options.includeOwnUnapproved
    ? sql`(`
        .append(moderatorRemoved)
        .append(sql` OR `)
        .append(buildOwnRejectedPostClause(candidateAlias, rootAlias, currentUserId))
        .append(sql`)`)
    : moderatorRemoved
  return buildPostAccessEligibilityFilter(
    candidateAlias,
    rootAlias,
    { ...options, requireActiveCommunity: false },
    options.includeOwnUnapproved
      ? buildOwnPostApprovalClause(candidateAlias, rootAlias, currentUserId)
      : undefined,
    removedReview,
  )
}
