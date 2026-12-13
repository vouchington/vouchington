import { read, write, type QueryOptions, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'

export type TestReportIntegrityFlag = {
  id: string
  post_id: string | null
  reported_user_id: string | null
  hostname_id: string | null
  rss_feed_item_id: string | null
  flag_type: string
  reporter_count: number
  new_account_reporter_percent: number
  resolved_at: Date | null
  resolution: string | null
}

export type TestReportAbusePenalty = {
  id: string
  user_id: string
  reason: string
  source_flag_id: string | null
  revoked_at: Date | null
}

export async function getTestReportIntegrityFlagsByPostId(
  postId: string,
): Promise<TestReportIntegrityFlag[]> {
  const { rows } = await read(sql`/* getTestReportIntegrityFlagsByPostId */
    SELECT id, post_id, reported_user_id, hostname_id, rss_feed_item_id,
           flag_type, reporter_count, new_account_reporter_percent, resolved_at, resolution
    FROM report_integrity_flags
    WHERE post_id = ${postId}
    ORDER BY id DESC
  `)
  return rows as TestReportIntegrityFlag[]
}

export async function getTestReportIntegrityFlagsByUserId(
  reportedUserId: string,
): Promise<TestReportIntegrityFlag[]> {
  const { rows } = await read(sql`/* getTestReportIntegrityFlagsByUserId */
    SELECT id, post_id, reported_user_id, hostname_id, rss_feed_item_id,
           flag_type, reporter_count, new_account_reporter_percent, resolved_at, resolution
    FROM report_integrity_flags
    WHERE reported_user_id = ${reportedUserId}
    ORDER BY id DESC
  `)
  return rows as TestReportIntegrityFlag[]
}

/** Reporter user ids stored as rows for a flag, ordered by user id. */
export async function getTestReportIntegrityFlagReporterIds(flagId: string): Promise<string[]> {
  const { rows } = await read<{ user_id: string }>(sql`/* getTestReportIntegrityFlagReporterIds */
    SELECT user_id
    FROM report_integrity_flag_reporters
    WHERE flag_id = ${flagId}
    ORDER BY user_id
  `)
  return rows.map(row => row.user_id)
}

/** The flag's stored `details` document, without the rebuilt reporter ids. */
export async function getTestReportIntegrityFlagStoredDetails(
  flagId: string,
): Promise<Record<string, unknown>> {
  const { rows } = await read<{ details: Record<string, unknown> }>(
    sql`/* getTestReportIntegrityFlagStoredDetails */
    SELECT details
    FROM report_integrity_flags
    WHERE id = ${flagId}
  `,
  )
  return rows[0]!.details
}

export async function getTestReportAbusePenaltiesByFlagId(
  flagId: string,
): Promise<TestReportAbusePenalty[]> {
  const { rows } = await read(sql`/* getTestReportAbusePenaltiesByFlagId */
    SELECT id, user_id, reason, source_flag_id, revoked_at
    FROM report_abuse_penalties
    WHERE source_flag_id = ${flagId}
    ORDER BY id DESC
  `)
  return rows as TestReportAbusePenalty[]
}

export async function getTestReportAbusePenaltiesByUserId(
  userId: string,
): Promise<TestReportAbusePenalty[]> {
  const { rows } = await read(sql`/* getTestReportAbusePenaltiesByUserId */
    SELECT id, user_id, reason, source_flag_id, revoked_at
    FROM report_abuse_penalties
    WHERE user_id = ${userId}
    ORDER BY id DESC
  `)
  return rows as TestReportAbusePenalty[]
}

export async function getTestUserBadFaithReporterAt(userId: string): Promise<Date | null> {
  const { rows } = await read(sql`/* getTestUserBadFaithReporterAt */
    SELECT bad_faith_reporter_at
    FROM view_users_private
    WHERE id = ${userId}
  `)
  const row = rows[0] as { bad_faith_reporter_at: Date | null } | undefined
  return row?.bad_faith_reporter_at ?? null
}

export async function insertTestReportAbusePenalty(options: {
  userId: string
  createdById: string
  sourceFlagId?: string
  revokedAt?: Date
  revokedById?: string
  createdAt?: Date
}): Promise<string> {
  const id = options.createdAt ? uuidv7({ msecs: options.createdAt.getTime() }) : null
  const { rows } = await write<{ id: string }>(sql`/* insertTestReportAbusePenalty */
    INSERT INTO report_abuse_penalties (id, user_id, reason, source_flag_id, created_by_id, revoked_at, revoked_by_id)
    VALUES (
      COALESCE(${id}::uuid, uuidv7()),
      ${options.userId},
      'mass_report_campaign',
      ${options.sourceFlagId ?? null}::uuid,
      ${options.createdById},
      ${options.revokedAt ?? null},
      ${options.revokedById ?? null}::uuid
    )
    RETURNING id
  `)
  return rows[0]!.id
}

export async function setTestReportAbusePenaltyReviewDueAt(
  id: string,
  dueAt: Date | string,
  options: QueryOptions = {},
): Promise<void> {
  await write(
    sql`/* setTestReportAbusePenaltyReviewDueAt */
    UPDATE report_abuse_penalties SET review_due_at = ${dueAt} WHERE id = ${id}::uuid
  `,
    options,
  )
}

export async function insertTestReportIntegrityFlag(options: {
  query?: TransactionQuery
  postId?: string
  reportedUserId?: string
  hostnameId?: string
  rssId?: string
  reporterCount?: number
  newAccountReporterPct?: number
  reporterUserIds?: string[]
  resolvedAt?: Date | null
  resolution?: string | null
}): Promise<string> {
  const {
    postId = null,
    reportedUserId = null,
    hostnameId = null,
    rssId = null,
    reporterCount = 5,
    newAccountReporterPct = 0.6,
    reporterUserIds = [],
    resolvedAt = null,
    resolution = null,
  } = options

  const { rows } = await (options.query ?? write)<{
    id: string
  }>(sql`/* insertTestReportIntegrityFlag */
    WITH flag AS (
      INSERT INTO report_integrity_flags
        (post_id, reported_user_id, hostname_id, rss_feed_item_id,
         flag_type, reporter_count, new_account_reporter_percent, resolved_at, resolution)
      VALUES (
        ${postId}::uuid,
        ${reportedUserId}::uuid,
        ${hostnameId}::uuid,
        ${rssId}::uuid,
        'mass_report_suspected',
        ${reporterCount},
        ${newAccountReporterPct},
        ${resolvedAt === undefined ? null : resolvedAt},
        ${resolution === undefined ? null : resolution}
      )
      RETURNING id
    ), reporters AS (
      INSERT INTO report_integrity_flag_reporters (flag_id, user_id)
      SELECT flag.id, reporter.id
      FROM flag CROSS JOIN unnest(${reporterUserIds}::uuid[]) AS reporter(id)
    )
    SELECT id FROM flag
  `)
  return rows[0]!.id
}
