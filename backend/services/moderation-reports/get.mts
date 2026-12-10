import { read, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
export type { CommunityBanEvasionContext } from './config.mts'
import { assertMutableSortCursorIsCurrent } from './cursor-sort-keys.mts'
import { applyDeletedTargetLabel } from './deleted-target-label.mts'
import { attachJudgements } from './judgement-attach.mts'
import { attachPostModerationContext } from './post-moderation-context-attach.mts'
import { attachBanEvasionContext } from './ban-evasion-context-attach.mts'
import {
  buildListModerationReportsQuery,
  type ListModerationReportsQueryOptions,
} from './list-query-sql.mts'

import type { PendingModerationReport } from './pending-moderation-report.mts'
export type { PendingModerationReport } from './pending-moderation-report.mts'

/** Redacted view: omits reporter identity, note, resolved_by_id, admin path, and the AI
 * judgement (staff-only, since its public_response is derived from reporter notes). */
export type RedactedModerationReport = Omit<
  PendingModerationReport,
  | 'reporter_user_id'
  | 'reporter_username'
  | 'reporter_display_name'
  | 'note'
  | 'resolved_by_id'
  | 'resolver_username'
  | 'resolver_display_name'
  | 'admin_action_path'
  | 'target_is_restricted'
  | 'target_user_id'
  | 'judgement'
  | 'community_ban_evasion'
  | 'is_system_generated'
  | 'automatic_judgement_enabled'
>

export type ListModerationReportsOptions = ListModerationReportsQueryOptions

export async function listModerationReports(
  options: ListModerationReportsOptions,
  queryOptions?: QueryOptions,
) {
  const {
    limit,
    status = 'pending',
    sort = 'severity',
    beforeCursor,
    cursorDirection = 'after',
    excludeSystemGenerated = false,
    reporterUserId,
  } = options
  if (beforeCursor) {
    await assertMutableSortCursorIsCurrent(beforeCursor, sort, status, {
      ...queryOptions,
      excludeSystemGenerated,
      reporterUserId,
    })
  }

  const query = sql`/* listModerationReports */`.append(buildListModerationReportsQuery(options))
  const { rows } = await read<PendingModerationReport>(query, queryOptions)
  const hasNextPage = rows.length > limit
  let pageRows = hasNextPage ? (rows as PendingModerationReport[]).slice(0, limit) : rows
  if (cursorDirection === 'before') pageRows = pageRows.toReversed()
  // ast-grep-ignore: no-three-sequential-awaits -- attachJudgements returns withJudgements consumed by attachPostModerationContext, whose withContext rows feed attachBanEvasionContext
  const withJudgements = await attachJudgements(pageRows.map(applyDeletedTargetLabel), queryOptions)
  const withContext = await attachPostModerationContext(withJudgements, 'staff', queryOptions)
  const reports = await attachBanEvasionContext(withContext, queryOptions)
  return {
    reports,
    hasNextPage: cursorDirection === 'before' ? Boolean(beforeCursor) : hasNextPage,
    hasPreviousPage: cursorDirection === 'before' ? hasNextPage : Boolean(beforeCursor),
  }
}
