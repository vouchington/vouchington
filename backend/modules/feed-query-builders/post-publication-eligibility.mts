import { assertSafeSqlAlias } from '@modules/utils/sql-alias'
import sql, { type SQLStatement } from 'sql-template-strings'
import {
  buildCommunityAccessClause,
  buildCommunityPublicationStateClause,
  buildNonDeletedClause,
  buildRootDiscoveryAudienceAccessClause,
} from './post-publication-eligibility-clauses.mts'
import { buildStorySourceAccessClause } from './post-publication-story-source-clause.mts'
import { buildOwnPostApprovalClause } from './post-publication-approval-clause.mts'
import { buildPostAccessEligibilityFilter } from './post-publication-access.mts'
import { buildDiscoveryStateClause } from './post-publication-discovery-state.mts'

export type DirectPostEligibilityOptions = {
  currentUserId: string | null
  isModerationStaff: boolean
}

export type PublicPostEligibilityOptions = {
  includeArchivedCommunities?: boolean
  includeRegisteredAudience?: boolean
  /** Also matches a post hidden only because a site or community moderator has yet to approve it. */
  includeAwaitingApproval?: boolean
  reuseCandidateAuthorCheck?: boolean
}

export type ViewerPostDiscoveryEligibilityOptions = {
  currentUserId: string
  includeArchivedCommunities?: boolean
  isAdministrator: boolean
}

/** Builds recipient-independent state for notification reconciliation. */
export function buildNotificationPostEligibilityFilter(
  candidateAlias: string,
  rootAlias: string,
): SQLStatement {
  assertSafeSqlAlias(candidateAlias)
  assertSafeSqlAlias(rootAlias)

  return sql`(`
    .append(buildNonDeletedClause(candidateAlias, rootAlias))
    .append(sql` AND `)
    .append(`${candidateAlias}.approved_at IS NOT NULL`)
    .append(sql` AND `)
    .append(`${rootAlias}.approved_at IS NOT NULL`)
    .append(sql` AND `)
    .append(buildDiscoveryStateClause(candidateAlias, rootAlias))
    .append(sql` AND `)
    .append(buildCommunityPublicationStateClause(rootAlias, true))
    .append(sql` AND `)
    .append(buildStorySourceAccessClause(rootAlias))
    .append(sql`)`)
}

/**
 * Builds the anonymous publication predicate shared by discovery readers.
 */
export function buildPublicPostEligibilityFilter(
  candidateAlias: string,
  rootAlias: string,
  options?: PublicPostEligibilityOptions,
): SQLStatement {
  return buildAnonymousPostEligibilityFilter(candidateAlias, rootAlias, options, true)
}

/** Builds anonymous publication eligibility while intentionally ignoring archive state. */
export function buildOtherwisePublicPostEligibilityFilter(
  candidateAlias: string,
  rootAlias: string,
  options?: PublicPostEligibilityOptions,
): SQLStatement {
  return buildAnonymousPostEligibilityFilter(candidateAlias, rootAlias, options, false)
}

function buildAnonymousPostEligibilityFilter(
  candidateAlias: string,
  rootAlias: string,
  options: PublicPostEligibilityOptions | undefined,
  requireUnarchived: boolean,
): SQLStatement {
  assertSafeSqlAlias(candidateAlias)
  assertSafeSqlAlias(rootAlias)

  const statement = sql`(`
    .append(buildNonDeletedClause(candidateAlias, rootAlias, options?.reuseCandidateAuthorCheck))
    .append(sql` AND `)
    .append(buildSiteApprovalClause(candidateAlias, rootAlias, options))
  statement
    .append(sql` AND `)
    .append(
      buildDiscoveryStateClause(
        candidateAlias,
        rootAlias,
        requireUnarchived,
        options?.reuseCandidateAuthorCheck,
      ),
    )
    .append(sql` AND `)
    .append(`${rootAlias}.privacy = 'public'`)
    .append(sql` AND `)
    .append(
      options?.includeRegisteredAudience === true
        ? `${rootAlias}.broadcast IN ('everyone', 'users')`
        : `${rootAlias}.broadcast = 'everyone'`,
    )
    .append(sql` AND `)
    .append(
      buildCommunityAccessClause(
        rootAlias,
        null,
        options?.includeArchivedCommunities !== true,
        options?.includeAwaitingApproval === true ? sql`TRUE` : undefined,
      ),
    )
    .append(sql` AND `)
    .append(buildStorySourceAccessClause(rootAlias))
  return statement.append(sql`)`)
}

function buildSiteApprovalClause(
  candidateAlias: string,
  rootAlias: string,
  options: PublicPostEligibilityOptions | undefined,
): string {
  return options?.includeAwaitingApproval === true
    ? `${candidateAlias}.rejected_at IS NULL AND ${rootAlias}.rejected_at IS NULL`
    : `${candidateAlias}.approved_at IS NOT NULL AND ${rootAlias}.approved_at IS NOT NULL`
}

/** Builds discovery eligibility while retaining author, audience, and staff access. */
export function buildViewerPostDiscoveryEligibilityFilter(
  candidateAlias: string,
  rootAlias: string,
  options: ViewerPostDiscoveryEligibilityOptions,
): SQLStatement {
  const directEligibility = buildPostAccessEligibilityFilter(candidateAlias, rootAlias, {
    currentUserId: options.currentUserId,
    isModerationStaff: options.isAdministrator,
    requireActiveCommunity: options.includeArchivedCommunities !== true,
  })
  const statement = sql`(`
    .append(directEligibility)
    .append(sql` AND `)
    .append(buildDiscoveryStateClause(candidateAlias, rootAlias))
  if (!options.isAdministrator) {
    statement
      .append(sql` AND `)
      .append(buildRootDiscoveryAudienceAccessClause(rootAlias, options.currentUserId))
  }
  return statement.append(sql`)`)
}

/**
 * Builds the current-state direct-reader predicate for a candidate post and its
 * access root. Callers must join `rootAlias` to COALESCE(candidate.root_post_id,
 * candidate.id) before composing this statement.
 *
 * Archive and suspension are intentionally not considered here: a direct link
 * remains available when its otherwise-visible content is archived or its
 * author is suspended. Discovery callers use a stricter predicate in PR 2.
 */
export function buildDirectPostEligibilityFilter(
  candidateAlias: string,
  rootAlias: string,
  options: DirectPostEligibilityOptions,
): SQLStatement {
  return buildPostAccessEligibilityFilter(candidateAlias, rootAlias, {
    ...options,
    requireActiveCommunity: false,
  })
}

/**
 * The direct-reader predicate, plus the viewer's own post while it waits for community approval or
 * is held by automod. Only for reading, editing and deleting that one post, never for lists or
 * interactions.
 */
export function buildOwnPostEligibilityFilter(
  candidateAlias: string,
  rootAlias: string,
  options: DirectPostEligibilityOptions,
): SQLStatement {
  return buildPostAccessEligibilityFilter(
    candidateAlias,
    rootAlias,
    { ...options, requireActiveCommunity: false },
    buildOwnPostApprovalClause(candidateAlias, rootAlias, options.currentUserId),
  )
}
