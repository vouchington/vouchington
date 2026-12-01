import { read, withPrimaryReads, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import createError from 'http-errors'
import { moderatorMembershipSql } from './moderator-content-sql.mts'

type ReportResolutionContext = {
  case_id: string
  status: string
  is_in_community_scope: boolean
  derived_community_id: string | null
  target_post_id: string | null
  /** The reported post or comment was written by a moderator (owner or moderator) of the community it belongs to. */
  is_about_community_moderator: boolean
  community_moderator_id: string | null
}

/**
 * Reports about a community moderator's own content are routed around that moderator: other
 * moderators and site staff handle them. `restrictedActorId` is the acting moderator, never site
 * staff.
 */
export function assertNotModeratorsOwnContent(
  context: Pick<ReportResolutionContext, 'is_about_community_moderator' | 'community_moderator_id'>,
  restrictedActorId: string | null | undefined,
): void {
  if (
    restrictedActorId &&
    context.is_about_community_moderator &&
    context.community_moderator_id === restrictedActorId
  ) {
    throw createError(403, 'Forbidden')
  }
}

export async function getReportResolutionContext(
  reportId: string,
  communityId?: string,
  options?: QueryOptions,
) {
  const { rows } = await read(
    sql`/* getReportResolutionContext */
      SELECT
        r.case_id,
        CASE
          WHEN r.reviewed_at IS NULL THEN 'pending'
          ELSE r.resolution_action::text
        END AS status,
        CASE
          WHEN ${communityId ?? null}::uuid IS NULL THEN true
          WHEN r.post_id IS NOT NULL THEN
            COALESCE(target_post.community_id, root_post.community_id) = ${communityId ?? null}::uuid
          ELSE false
        END AS is_in_community_scope,
        CASE
          WHEN r.post_id IS NOT NULL THEN
            COALESCE(target_post.community_id, root_post.community_id)
          ELSE NULL
        END AS derived_community_id,
        CASE
          WHEN r.post_id IS NOT NULL THEN target_post.id
          ELSE NULL
        END AS target_post_id,
        COALESCE(
          r.post_id IS NOT NULL AND moderator_member.user_id IS NOT NULL,
          false
        ) AS is_about_community_moderator,
        moderator_member.user_id AS community_moderator_id
    FROM moderation_reports r
    LEFT JOIN posts target_post
      ON r.post_id IS NOT NULL
      AND target_post.id = r.post_id
    LEFT JOIN posts root_post
      ON r.post_id IS NOT NULL
      AND target_post.post_type = 'comment'
      AND root_post.id = target_post.root_post_id
    LEFT JOIN community_members moderator_member
      ON r.post_id IS NOT NULL
      AND `.append(
      moderatorMembershipSql(
        'moderator_member',
        sql`COALESCE(target_post.community_id, root_post.community_id)`,
        sql`target_post.created_by_id`,
      ),
    ).append(sql`
    WHERE r.id = ${reportId}
    LIMIT 1
  `),
    options,
  )

  return rows[0] as ReportResolutionContext | undefined
}

/** Loads the report on the primary (a fresh moderator promotion must count) and applies the own-content guard. */
export async function assertActorNotModeratorOfReport(
  reportId: string,
  communityId: string,
  restrictedActorId: string | null | undefined,
): Promise<void> {
  const context = await withPrimaryReads(() => getReportResolutionContext(reportId, communityId))
  if (!context) throw createError(404, 'Report not found')
  assertNotModeratorsOwnContent(context, restrictedActorId)
}
