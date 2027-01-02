import { read, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
export type { CommunityBanEvasionContext } from './config.mts'
import { assertMutableSortCursorIsCurrent } from './cursor-sort-keys.mts'
import { enrichModerationReports } from './enrich-reports.mts'
import { maskReportTargetAuthor } from './target-author.mts'
import type { PrivateUser } from '@services/users/types'
import {
  buildListModerationReportsQuery,
  type ListModerationReportsQueryOptions,
} from './list-query-sql.mts'

import type { PendingModerationReport } from './pending-moderation-report.mts'
export type { PendingModerationReport } from './pending-moderation-report.mts'

/** Redacted view: omits reporter identity, notes, resolved_by_id, admin path, and the AI
 * judgement (staff-only, since its public_response is derived from reporter notes). */
export type RedactedModerationReport = Omit<
  PendingModerationReport,
  | 'reporter_user_id'
  | 'reporter_username'
  | 'reporter_display_name'
  | 'reporter_is_deleted'
  | 'note'
  | 'reported_note'
  | 'url_vouch_note_id'
  | 'can_remove_vouch_note'
  | 'resolved_by_id'
  | 'resolver_username'
  | 'resolver_display_name'
  | 'resolver_is_deleted'
  | 'admin_action_path'
  | 'target_is_restricted'
  | 'removed_from_community'
  | 'target_user_id'
  | 'judgement'
  | 'community_ban_evasion'
  | 'is_system_generated'
  | 'automatic_judgement_enabled'
>

export type ListModerationReportsOptions = ListModerationReportsQueryOptions & {
  /** Decides who sees an anonymous post's author; hidden when omitted. */
  viewer?: PrivateUser | null
}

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
    viewer,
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
  const withBanEvasion = await enrichModerationReports(pageRows, queryOptions)
  const reports = withBanEvasion.map(report => maskReportTargetAuthor(report, viewer))
  return {
    reports,
    hasNextPage: cursorDirection === 'before' ? Boolean(beforeCursor) : hasNextPage,
    hasPreviousPage: cursorDirection === 'before' ? hasNextPage : Boolean(beforeCursor),
  }
}
