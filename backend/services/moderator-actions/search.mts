import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { decodeUuidCursor, encodeCursor, isSimpleCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { ModeratorAction } from './types.mts'
import type { ModeratorActionType } from './config.mts'

export interface SearchModeratorActionsOptions extends QueryOptions {
  communityId?: string
  global?: boolean
  actorId?: string
  actionType?: ModeratorActionType
  limit?: number
  after?: string
}

type ModeratorActionRow = ModeratorAction & { automod_rule_text: string | null }

export async function searchModeratorActions(options?: SearchModeratorActionsOptions): Promise<{
  results: ModeratorAction[]
  page_info: PageInfo
  /**
   * By action id, the rule wording that made each automod entry. Kept off `results`, which staff
   * views serialize whole: only community moderation history, open to the community's moderators
   * and platform staff, may return it.
   */
  automod_rules: Record<string, { rule_text: string }>
}> {
  const limit = options?.limit ?? 25
  assert(Number.isInteger(limit), 422, 'limit must be an integer')
  assert(limit > 0 && limit <= 100, 422, 'limit must be between 1 and 100')

  let cursorId: string | undefined
  if (options?.after) {
    const cursor = decodeUuidCursor(options.after, isSimpleCursor, 'Invalid cursor format')
    cursorId = cursor.id
  }

  // Restriction ids are child rows, not stored metadata; rebuild `restriction_ids` (activate)
  // and `restriction_id` (lift) so the returned metadata keeps its shape.
  const query = sql`/* searchModeratorActions */
    SELECT
      ma.id,
      ma.community_id,
      ma.moderation_transparency_community_id,
      ma.actor_user_id,
      ma.action_type,
      ma.post_id,
      ma.target_user_id,
      ma.report_id,
      ma.review_dispute_id,
      ma.moderation_appeal_id,
      ma.community_application_id,
      ma.topic_claim_id,
      ma.report_integrity_flag_id,
      ma.report_abuse_penalty_id,
      ma.agent_moderation_id,
      ma.oauth_client_id,
      ma.user_moderator_note_id,
      ma.hostname_crawler_configuration_id,
      ma.topic_id,
      ma.operation_request_action_id,
      ma.queue_name,
      ma.scheduled_job_key,
      ma.backfill_key,
      ma.rss_category_text,
      ma.admin_import_batch_id,
      ma.reason,
      ma.automod_rule_text,
      ma.metadata || CASE ma.action_type
        WHEN 'activate_restriction' THEN jsonb_build_object('restriction_ids', COALESCE((
          SELECT jsonb_agg(restriction.id ORDER BY restriction.restriction_type, restriction.id)
          FROM moderator_action_community_restrictions link
          JOIN community_restrictions restriction ON restriction.id = link.community_restriction_id
          WHERE link.moderator_action_id = ma.id
        ), '[]'::jsonb))
        WHEN 'lift_restriction' THEN jsonb_build_object('restriction_id', (
          SELECT link.community_restriction_id
          FROM moderator_action_community_restrictions link
          WHERE link.moderator_action_id = ma.id
          ORDER BY link.community_restriction_id
          LIMIT 1
        ))
        ELSE '{}'::jsonb
      END AS metadata,
      ma.created_at
    FROM moderator_actions ma
    WHERE TRUE
  `

  const useCommunityTypeOrder =
    options?.communityId !== undefined &&
    options.actionType !== undefined &&
    options.actorId === undefined
  if (useCommunityTypeOrder) {
    // Single-value ranges keep both scope keys in the ordered index walk.
    query.append(sql` AND ma.community_id BETWEEN ${options.communityId} AND ${options.communityId}
      AND ma.action_type BETWEEN ${options.actionType} AND ${options.actionType}`)
  } else if (options?.communityId !== undefined) {
    query.append(sql` AND ma.community_id = ${options.communityId}`)
  } else if (options?.global) {
    query.append(sql` AND ma.community_id IS NULL`)
  }

  if (options?.actorId !== undefined) {
    query.append(sql` AND ma.actor_user_id = ${options.actorId}`)
  }

  if (!useCommunityTypeOrder && options?.actionType !== undefined) {
    query.append(sql` AND ma.action_type = ${options.actionType}`)
  }

  if (cursorId !== undefined) {
    query.append(sql` AND ma.id < ${cursorId}`)
  }

  query.append(
    useCommunityTypeOrder
      ? ' ORDER BY ma.community_id ASC, ma.action_type ASC, ma.id DESC'
      : ' ORDER BY ma.id DESC',
  )
  query.append(sql` LIMIT ${limit + 1}`)

  const { rows } = await read<ModeratorActionRow>(query, options)

  const hasNextPage = rows.length > limit
  const results: ModeratorAction[] = []
  const automodRules: Record<string, { rule_text: string }> = {}
  for (let i = 0; i < Math.min(rows.length, limit); i++) {
    const { automod_rule_text, ...action } = rows[i]!
    results.push(action)
    if (automod_rule_text !== null) automodRules[action.id] = { rule_text: automod_rule_text }
  }

  return {
    results,
    automod_rules: automodRules,
    page_info: {
      has_next_page: hasNextPage,
      end_cursor:
        hasNextPage && results.length > 0 ? encodeCursor({ id: results.at(-1)!.id }) : null,
      start_cursor: results.length > 0 ? encodeCursor({ id: results[0]!.id }) : null,
    },
  }
}
