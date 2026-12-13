import type { ModerationReportEntityType } from '@voucha/types/entities/moderation-case'
import { read, write } from '@data-stores/psql'
import { v7 as uuidv7 } from 'uuid'
import sql from 'sql-template-strings'
import type { ModerationJudgementAction } from '@ts-shared/utils/moderation-policy'
import type { ModerationReportReason } from '@ts-shared/utils/moderation-reports'
import { moderationTarget, openOrGetOpenCase } from './_moderation-case-support.mts'
import { getTestReportJudgementContext } from './_moderation-report-judgement-context.mts'
// Re-export status helpers so existing test-helper import paths remain stable.
export {
  insertTestSystemModerationReport,
  getTestSystemModerationReportStatus,
  getTestModerationReportEscalatedAt,
  getTestModerationReportStatus,
  listTestPendingUserReportCommunityIds,
} from './moderation-report-status.mts'
export async function insertTestModerationReport(options: {
  reporterUserId: string
  entityType: ModerationReportEntityType
  entityId: string
  reason?: ModerationReportReason
  note?: string
  createdAt?: Date
  id?: string
  communityId?: string
}): Promise<string> {
  const target = moderationTarget(options.entityType, options.entityId)
  const caseId = await openOrGetOpenCase({
    entityType: options.entityType,
    entityId: options.entityId,
  })
  const reportId =
    options.id ??
    (options.createdAt ? uuidv7({ msecs: options.createdAt.getTime(), seq: 0 }) : undefined)
  const query = sql`/* insertTestModerationReport */
    INSERT INTO moderation_reports (
      id, reporter_user_id, post_id, reported_user_id, hostname_id, rss_feed_item_id,
      case_id, reason, original_reason, community_id, moderation_transparency_community_id, note, created_via
    ) VALUES (
      COALESCE(${reportId ?? null}::uuid, uuidv7()), ${options.reporterUserId},
      ${target.post}, ${target.user}, ${target.hostname}, ${target.feedItem}, ${caseId},
      ${options.reason ?? 'spam'}, ${options.reason ?? 'spam'},
      ${options.communityId ?? null}, ${options.communityId ?? null}, ${options.note ?? null}, 'system'
    ) RETURNING id`
  const { rows } = await write<{ id: string }>(query)
  return rows[0]!.id
}
export async function getTestModerationReportTransparencyCommunityId(
  reportedUserId: string,
): Promise<string | null | undefined> {
  const { rows } = await read<{ moderation_transparency_community_id: string | null }>(
    sql`/* getTestModerationReportTransparencyCommunityId */
    SELECT moderation_transparency_community_id
    FROM moderation_reports
    WHERE reported_user_id = ${reportedUserId}::uuid
    ORDER BY id DESC
    LIMIT 1
  `,
  )
  return rows[0]?.moderation_transparency_community_id
}

export async function getTestModerationReportCaseId(reportId: string): Promise<string> {
  const { rows } = await read<{ case_id: string }>(
    sql`/* getTestModerationReportCaseId */ SELECT case_id FROM moderation_reports WHERE id = ${reportId}::uuid LIMIT 1`,
  )
  const caseId = rows[0]?.case_id
  if (!caseId) throw new Error(`Moderation report ${reportId} has no case`)
  return caseId
}

export async function updateTestModerationReportReason(
  reportId: string,
  reason: ModerationReportReason,
): Promise<void> {
  await write(sql`/* updateTestModerationReportReason */
    UPDATE moderation_reports
    SET reason = ${reason}
    WHERE id = ${reportId}::uuid
  `)
}

export async function updateTestModerationReportOriginalReason(
  reportId: string,
  reason: ModerationReportReason,
): Promise<void> {
  await write(sql`/* updateTestModerationReportOriginalReason */
    UPDATE moderation_reports
    SET original_reason = ${reason}
    WHERE id = ${reportId}::uuid
  `)
}

export async function insertTestModerationReportsForTarget(options: {
  reporterUserIds: string[]
  entityType: ModerationReportEntityType
  entityId: string
  reason?: ModerationReportReason
  createdAt?: Date
}): Promise<string[]> {
  if (options.reporterUserIds.length === 0) return []
  const target = moderationTarget(options.entityType, options.entityId)

  const caseId = await openOrGetOpenCase({
    entityType: options.entityType,
    entityId: options.entityId,
  })
  const createdAt = options.createdAt
  const reportIds: Array<string | null> = createdAt
    ? options.reporterUserIds.map((_, index) => uuidv7({ msecs: createdAt.getTime(), seq: index }))
    : options.reporterUserIds.map(() => null)
  const { rows } = await write<{ id: string; reporter_user_id: string }>(
    `/* insertTestModerationReportsForTarget */
     INSERT INTO moderation_reports (
       id, reporter_user_id, post_id, reported_user_id, hostname_id, rss_feed_item_id,
       case_id, reason, original_reason, created_via
     )
     SELECT COALESCE(report_id, uuidv7()), reporter_user_id, $3, $4, $5, $6, $7, $8, $8, 'system'
     FROM unnest($1::uuid[], $2::uuid[]) WITH ORDINALITY AS input(reporter_user_id, report_id, ord)
     ORDER BY ord RETURNING id, reporter_user_id`,
    [
      options.reporterUserIds,
      reportIds,
      target.post,
      target.user,
      target.hostname,
      target.feedItem,
      caseId,
      options.reason ?? 'spam',
    ],
  )
  const idByReporterUserId = new Map(rows.map(row => [row.reporter_user_id, row.id]))
  return options.reporterUserIds.map(reporterUserId => idByReporterUserId.get(reporterUserId)!)
}

export async function insertTestReportJudgement(options: {
  entityType: ModerationReportEntityType
  entityId: string
  createdAt?: Date
  triggeringReportId?: string | null
  recommendedAction?: ModerationJudgementAction
  publicResponse?: string
  internalResponse?: string
}): Promise<string> {
  const target = moderationTarget(options.entityType, options.entityId)

  const triggeringReportId =
    options.triggeringReportId === undefined ? null : options.triggeringReportId

  let caseId: string | null = null
  if (triggeringReportId) {
    const { rows: reportRows } = await read<{ case_id: string | null }>(
      sql`/* insertTestReportJudgement:caseId */ SELECT case_id FROM moderation_reports WHERE id = ${triggeringReportId}::uuid LIMIT 1`,
    )
    caseId = reportRows[0]?.case_id ?? null
  }
  if (!caseId) {
    caseId = await openOrGetOpenCase({
      entityType: options.entityType,
      entityId: options.entityId,
    })
  }
  const context = await getTestReportJudgementContext(options.entityType, options.entityId)
  const judgementId = options.createdAt && uuidv7({ msecs: options.createdAt.getTime(), seq: 0 })
  const query = sql`/* insertTestReportJudgement */ INSERT INTO moderation_report_judgements (
      id, post_id, reported_user_id, hostname_id, rss_feed_item_id,
      case_id, triggering_report_id, recommended_action, public_response, internal_response, model, context_hash, context_report_count, is_context_report_count_capped, context_note_hash, context_max_reason_rank)
    VALUES (
      COALESCE(${judgementId || null}::uuid, uuidv7()),
      ${target.post}, ${target.user}, ${target.hostname}, ${target.feedItem},
      ${caseId},
      ${triggeringReportId},
      ${options.recommendedAction ?? 'no_action'},
      ${options.publicResponse ?? 'No action required at this time.'},
      ${options.internalResponse ?? 'Content appears to comply with community guidelines.'},
      'test',
      ${context.contextHash},
      ${context.reportCount}, ${context.reportCountCapped},
      ${context.noteHash},
      ${context.maxReasonRank}
    )
    RETURNING id`
  const { rows } = await write<{ id: string }>(query)
  return rows[0]!.id
}
