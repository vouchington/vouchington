import { assertNever } from '@modules/utils/assert-never'
import { query as executeQuery, read, type QueryOptions } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'
import assert from 'http-assert'
import {
  APPEAL_SLA_HOURS,
  MODERATION_APPEAL_HISTORY_RETENTION_MONTHS,
  type ModerationAppealStatus,
} from './config.mts'
import type { ModerationAppealResponse, ModerationAppealSummary } from './types.mts'
import {
  APPEAL_JOINS,
  APPEAL_SELECT,
  APPEAL_SUMMARY_JOINS,
  APPEAL_SUMMARY_SELECT,
} from './get-query.mts'
import {
  maskAnonymousAppellant,
  maskWarningAppealCase,
  type AppealViewer,
} from './mask-appellant.mts'

/**
 * `viewer` decides who sees a warning appeal's case, and who sees the appellant over an anonymous
 * post or a warning from a report; both are hidden when it is omitted.
 */
export type ModerationAppealReadOptions = QueryOptions & { viewer?: AppealViewer }

function addIsOverdue<T extends { status: ModerationAppealStatus; created_at: Date }>(
  appeal: T,
  now: Date,
): T {
  if (appeal.status !== 'pending') return appeal
  const ageHours = (now.getTime() - appeal.created_at.getTime()) / 3_600_000
  return { ...appeal, is_overdue: ageHours > APPEAL_SLA_HOURS }
}

export async function getModerationAppealById(
  id: string,
  viewer?: AppealViewer,
  now: Date = new Date(),
): Promise<ModerationAppealResponse | null> {
  return queryModerationAppealById(id, undefined, true, viewer, now)
}

/** Reads from the primary, or through `options.query` to see the caller's own uncommitted rows. */
export async function getModerationAppealByIdFromPrimary(
  id: string,
  { viewer, ...options }: ModerationAppealReadOptions = {},
  now: Date = new Date(),
): Promise<ModerationAppealResponse | null> {
  return queryModerationAppealById(id, options, false, viewer, now)
}

async function queryModerationAppealById(
  id: string,
  options: QueryOptions | undefined,
  defaultReadOnly: boolean,
  viewer: AppealViewer | undefined,
  now: Date,
): Promise<ModerationAppealResponse | null> {
  const statement = sql``
    .append(APPEAL_SELECT)
    .append(sql`
    FROM moderation_appeals ma
    `)
    .append(APPEAL_JOINS).append(sql`
    WHERE ma.id = ${id}
    LIMIT 1
  `)
  const { rows } = await executeQuery<ModerationAppealResponse>(
    `/* getModerationAppealById */\n    SELECT ${statement.text}`,
    statement.values,
    { ...options, readOnly: defaultReadOnly },
  )
  const row = rows[0]
  if (!row) return null
  return addIsOverdue(maskWarningAppealCase(maskAnonymousAppellant(row, viewer), viewer), now)
}

export async function getModerationAppealAfterMutation(
  id: string,
  options?: ModerationAppealReadOptions,
  now: Date = new Date(),
): Promise<ModerationAppealResponse> {
  const appeal = await getModerationAppealByIdFromPrimary(id, options, now)
  assert(appeal, 500, 'Appeal disappeared after mutation')
  return appeal
}

export type ListModerationAppealsOptions = {
  status?: ModerationAppealStatus
  limit?: number
  beforeId?: string | null
  appellantUserId?: string | null
  viewer?: AppealViewer
  now?: Date
}

export async function listModerationAppeals(
  options: ListModerationAppealsOptions & QueryOptions = {},
): Promise<{ appeals: ModerationAppealSummary[]; hasNextPage: boolean }> {
  const {
    status = options.appellantUserId ? undefined : 'pending',
    limit = 25,
    beforeId,
    appellantUserId,
    viewer,
    now = new Date(),
  } = options
  const fetchLimit = limit + 1

  const query = sql`/* listModerationAppeals */
    SELECT `
    .append(APPEAL_SUMMARY_SELECT)
    .append(sql`
    FROM moderation_appeals ma
    `)
    .append(APPEAL_SUMMARY_JOINS).append(sql`
    WHERE `)
  if (status) query.append(moderationAppealStatusPredicate(status))
  if (appellantUserId) {
    if (status) query.append(sql` AND `)
    query.append(sql`ma.appellant_user_id = ${appellantUserId}`)
    if (status !== 'pending') {
      query.append(sql`
        AND (ma.resolved_at IS NULL OR ma.resolved_at >= CURRENT_TIMESTAMP - make_interval(months => ${MODERATION_APPEAL_HISTORY_RETENTION_MONTHS}))
      `)
    }
  }
  if (beforeId) {
    query.append(sql` AND ma.id < ${beforeId}`)
  }
  // Pending rows share a NULL resolved_at, so this prefix exposes the queue index order.
  const order =
    status === 'pending' && !appellantUserId
      ? sql` ORDER BY ma.resolved_at, ma.id DESC`
      : sql` ORDER BY ma.id DESC`
  query.append(order).append(sql` LIMIT ${fetchLimit}`)

  const { rows } = await read(query, options)
  const appeals = (rows as ModerationAppealSummary[]).map(appeal =>
    addIsOverdue(maskAnonymousAppellant(appeal, viewer), now),
  )
  const hasNextPage = appeals.length > limit
  return { appeals: appeals.slice(0, limit), hasNextPage }
}

function moderationAppealStatusPredicate(status: ModerationAppealStatus): SQLStatement {
  switch (status) {
    case 'pending':
      return sql`ma.resolved_at IS NULL`
    case 'dismissed':
      return sql`ma.resolved_at IS NOT NULL AND ma.resolution_action = 'deny'`
    case 'resolved':
      return sql`ma.resolved_at IS NOT NULL AND ma.resolution_action != 'deny'`
    default:
      return assertNever(status, 'Unknown moderation appeal status')
  }
}
