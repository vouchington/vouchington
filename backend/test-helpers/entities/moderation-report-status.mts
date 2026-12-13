import type { ModerationReportEntityType } from '@voucha/types/entities/moderation-case'
import { read, write } from '@data-stores/psql'
import { v7 as uuidv7 } from 'uuid'
import sql from 'sql-template-strings'
import { BAN_EVASION_SYSTEM_USERNAME } from '@voucha/types/entities/user-constants'
import { moderationTarget, openOrGetOpenCase } from './_moderation-case-support.mts'
import { createSystemUser } from './users.mts'

export async function insertTestSystemModerationReport(
  entityType: ModerationReportEntityType,
  entityId: string,
  note?: string,
  createdAt?: Date,
  communityId?: string,
): Promise<string> {
  const target = moderationTarget(entityType, entityId)
  const caseId = await openOrGetOpenCase({ entityType, entityId })
  const systemUser = await createSystemUser(BAN_EVASION_SYSTEM_USERNAME)
  const reportId = createdAt ? uuidv7({ msecs: createdAt.getTime(), seq: 0 }) : undefined
  const insertQuery = sql`/* insertTestSystemModerationReport */
    INSERT INTO moderation_reports (
      id, reporter_user_id, post_id, reported_user_id, hostname_id, rss_feed_item_id,
      case_id, reason, original_reason, note, created_via, community_id, moderation_transparency_community_id
    ) VALUES (
      COALESCE(${reportId ?? null}::uuid, uuidv7()), ${systemUser.id},
      ${target.post}, ${target.user}, ${target.hostname}, ${target.feedItem},
      ${caseId}, 'other', 'other', ${note ?? null}, 'system', ${communityId ?? null}, ${communityId ?? null}
    ) ON CONFLICT DO NOTHING RETURNING id`
  const { rows } = await write<{ id: string }>(insertQuery)
  if (rows[0]) return rows[0].id
  const selectQuery = sql`/* insertTestSystemModerationReport */ SELECT id FROM moderation_reports
    WHERE reporter_user_id = ${systemUser.id}
      AND (post_id = ${target.post} OR reported_user_id = ${target.user}
        OR hostname_id = ${target.hostname} OR rss_feed_item_id = ${target.feedItem})
      AND reviewed_at IS NULL
      AND community_id IS NOT DISTINCT FROM ${communityId ?? null}::uuid LIMIT 1`
  const { rows: existing } = await read<{ id: string }>(selectQuery)
  return existing[0]!.id
}

export async function getTestSystemModerationReportStatus(
  entityType: ModerationReportEntityType,
  entityId: string,
  communityId?: string,
): Promise<string | null> {
  const target = moderationTarget(entityType, entityId)
  const query = sql`/* getTestSystemModerationReportStatus */ SELECT
      CASE
        WHEN mr.reviewed_at IS NULL THEN 'pending'
        ELSE mr.resolution_action::text
      END AS status
    FROM moderation_reports mr
    JOIN users u ON u.id = mr.reporter_user_id
    WHERE (mr.post_id = ${target.post} OR mr.reported_user_id = ${target.user}
        OR mr.hostname_id = ${target.hostname} OR mr.rss_feed_item_id = ${target.feedItem})
      AND u.username = ${BAN_EVASION_SYSTEM_USERNAME}
  `
  if (communityId) query.append(sql` AND mr.community_id = ${communityId}::uuid`)
  query.append(sql` LIMIT 1`)
  const { rows } = await read<{ status: string }>(query)
  return rows[0]?.status ?? null
}

export async function getTestModerationReportEscalatedAt(
  reportId: string,
): Promise<Date | null | undefined> {
  const { rows } = await read<{
    escalated_at: Date | null
  }>(sql`/* getTestModerationReportEscalatedAt */
    SELECT escalated_at FROM moderation_reports WHERE id = ${reportId}
  `)
  return rows[0]?.escalated_at
}

/** Pending user-report community stamps for one reported user, including a null global stamp. */
export async function listTestPendingUserReportCommunityIds(
  reportedUserId: string,
): Promise<Array<string | null>> {
  const { rows } = await read<{ moderation_transparency_community_id: string | null }>(sql`
    /* listTestPendingUserReportCommunityIds */
    SELECT moderation_transparency_community_id
    FROM moderation_reports
    WHERE reported_user_id = ${reportedUserId}::uuid
      AND reviewed_at IS NULL
    ORDER BY moderation_transparency_community_id ASC NULLS FIRST, id ASC
  `)
  return rows.map(row => row.moderation_transparency_community_id)
}

export async function getTestModerationReportStatus(reportId: string): Promise<string> {
  const { rows } = await read<{ status: string }>(
    sql`/* getTestModerationReportStatus */
      SELECT CASE WHEN reviewed_at IS NULL THEN 'pending' ELSE resolution_action::text END AS status
      FROM moderation_reports WHERE id = ${reportId}`,
  )
  return rows[0]?.status ?? 'not_found'
}
