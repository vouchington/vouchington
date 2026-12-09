import { beginTransaction, runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { copyrightPlacementPublicVisibleSql } from '@services/media-delivery-safety/copyright-placement-public-visible-sql'
import { collectKeysetPages } from './bounded-reads.mts'
import type {
  CopyrightPublicNotice,
  CopyrightPublicNoticeDetail,
} from './read-models-notice-types.mts'
import {
  copyrightTimelineEventTypesFor,
  type CopyrightTimelineAudience,
} from './timeline-visibility.mts'
import { getCopyrightSweepLimits } from './work-limits.mts'
export type { CopyrightPublicNoticeDetail } from './read-models-notice-types.mts'

export type CopyrightAcceptedNoticeCursorRow = CopyrightPublicNotice & {
  cursor_accepted_at: string
}

type CopyrightPublicNoticeRow = Omit<CopyrightPublicNotice, 'claimant'> & {
  claimant_user_id: string | null
  public_claimant_display_name: string | null
}

type CopyrightAcceptedNoticeCursorDatabaseRow = CopyrightPublicNoticeRow & {
  cursor_accepted_at: string
}

export const copyrightAcceptedNoticeCursorScope = 'copyright-notices:accepted-at-desc-id-desc'

export async function listAcceptedCopyrightNotices(
  options: { limit: number; after?: { timestamp: string; id: string } },
  transaction?: TransactionQuery,
): Promise<{ notices: CopyrightAcceptedNoticeCursorRow[]; hasNextPage: boolean }> {
  const query = sql`/* listAcceptedCopyrightNotices */
    WITH selected AS (
      SELECT notice.id, notice.jurisdiction, notice.received_at, notice.accepted_at,
        notice.provisional_withholding_at, notice.claimant_user_id
      FROM copyright_notices notice
      WHERE notice.accepted_at IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM copyright_notice_targets target
          WHERE target.copyright_notice_id = notice.id
        )
  `
  if (options.after) {
    query.append(sql`
      AND (notice.accepted_at, notice.id) < (${options.after.timestamp}::timestamptz, ${options.after.id})`)
  }
  query.append(sql`
      ORDER BY notice.accepted_at DESC, notice.id DESC
      LIMIT ${options.limit + 1}
    )
    SELECT notice.id, notice.jurisdiction, notice.received_at, notice.accepted_at,
      notice.provisional_withholding_at, targets.target_count,
      claimant.id AS claimant_user_id,
      COALESCE(claimant.display_account->>'name', claimant.username, 'Voucha member')
        AS public_claimant_display_name,
      to_char(
        notice.accepted_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) AS cursor_accepted_at
    FROM selected notice
    CROSS JOIN LATERAL (
      SELECT count(*)::integer AS target_count FROM copyright_notice_targets target
      WHERE target.copyright_notice_id = notice.id
    ) targets
    LEFT JOIN view_users_public claimant ON claimant.id = notice.claimant_user_id
    ORDER BY notice.accepted_at DESC, notice.id DESC
  `)
  const { rows } = await runWithTransaction(transaction, runQuery =>
    runQuery<CopyrightAcceptedNoticeCursorDatabaseRow>(query),
  )
  return {
    notices: rows.slice(0, options.limit).map(toCopyrightAcceptedNoticeCursorRow),
    hasNextPage: rows.length > options.limit,
  }
}

/**
 * The member-visible case. Its timeline is the audience allowlist in `timeline-visibility.mts`;
 * only the participant read model widens it, for staff.
 */
export async function getCopyrightPublicNoticeDetail(
  noticeId: string,
  timelineAudience: CopyrightTimelineAudience = 'member',
): Promise<CopyrightPublicNoticeDetail | null> {
  const timelineEventTypes = copyrightTimelineEventTypesFor(timelineAudience)
  await using transaction = await beginTransaction()
  const { rows: notices } =
    await transaction<CopyrightPublicNoticeRow>(sql`/* getCopyrightPublicNotice */
    SELECT notice.id, notice.jurisdiction, notice.received_at, notice.accepted_at,
      notice.provisional_withholding_at, count(target.id)::integer AS target_count,
      claimant.id AS claimant_user_id,
      COALESCE(claimant.display_account->>'name', claimant.username, 'Voucha member')
        AS public_claimant_display_name
    FROM copyright_notices notice
    JOIN copyright_notice_targets target ON target.copyright_notice_id = notice.id
    LEFT JOIN view_users_public claimant ON claimant.id = notice.claimant_user_id
    WHERE notice.id = ${noticeId} AND notice.accepted_at IS NOT NULL
    GROUP BY notice.id, claimant.id, claimant.display_account, claimant.username
    LIMIT 1
  `)
  const noticeRow = notices[0]
  if (!noticeRow) {
    await transaction.commit()
    return null
  }
  const notice = toCopyrightPublicNotice(noticeRow)
  const pageSize = getCopyrightSweepLimits().batchSize
  const [targets, timeline] = await Promise.all([
    // no-mistakes-disable-next-line query-reached-per-item: collectKeysetPages reads one entity's rows in keyset pages of the configured copyright batch size; each page needs the previous page's last row
    collectKeysetPages<CopyrightPublicNoticeDetail['targets'][number]>(
      pageSize,
      async (after, limit) => {
        const afterId = after?.id ?? null
        const targetsSql = sql`/* getCopyrightPublicNotice:targets */
          SELECT target.id, COALESCE(surface.surface_kind::text, 'post-image') AS surface,
            CASE WHEN `
        targetsSql.append(copyrightPlacementPublicVisibleSql())
        targetsSql.append(sql` THEN target.hosted_use_url ELSE NULL END AS hosted_use_url,
            CASE
              WHEN restriction.id IS NULL THEN 'pending'
              WHEN restriction.lifted_at IS NULL THEN 'active'
              ELSE 'lifted'
            END AS restriction_status
          FROM copyright_notice_targets target
          LEFT JOIN image_surface_placements surface ON surface.placement_id = target.placement_id
          LEFT JOIN LATERAL (
            SELECT current_restriction.id, current_restriction.lifted_at
            FROM copyright_restrictions current_restriction
            WHERE current_restriction.copyright_notice_target_id = target.id
            ORDER BY current_restriction.id DESC
            LIMIT 1
          ) restriction ON true
          WHERE target.copyright_notice_id = ${noticeId}
            AND (${afterId}::uuid IS NULL OR target.id > ${afterId}::uuid)
          ORDER BY target.id ASC
          LIMIT ${limit}
        `)
        const { rows } =
          await transaction<CopyrightPublicNoticeDetail['targets'][number]>(targetsSql)
        return rows
      },
    ),
    // no-mistakes-disable-next-line query-reached-per-item: collectKeysetPages reads one entity's rows in keyset pages of the configured copyright batch size; each page needs the previous page's last row
    collectKeysetPages<CopyrightPublicNoticeDetail['timeline'][number]>(
      pageSize,
      async (after, limit) => {
        const afterId = after?.id ?? null
        const { rows } = await transaction<CopyrightPublicNoticeDetail['timeline'][number]>(
          sql`/* getCopyrightPublicNotice:timeline */
            SELECT id, change_type AS event_type, created_at
            FROM copyright_notice_lifecycle_changes
            WHERE copyright_notice_id = ${noticeId}
              AND (${timelineEventTypes}::text[] IS NULL OR change_type = ANY(${timelineEventTypes}::copyright_notice_lifecycle_change_types[]))
              AND (${afterId}::uuid IS NULL OR id > ${afterId}::uuid)
            ORDER BY id ASC
            LIMIT ${limit}
          `,
        )
        return rows
      },
    ),
  ])
  await transaction.commit()
  return { ...notice, targets, timeline }
}

function toCopyrightAcceptedNoticeCursorRow(
  row: CopyrightAcceptedNoticeCursorDatabaseRow,
): CopyrightAcceptedNoticeCursorRow {
  return { ...toCopyrightPublicNotice(row), cursor_accepted_at: row.cursor_accepted_at }
}

function toCopyrightPublicNotice(row: CopyrightPublicNoticeRow): CopyrightPublicNotice {
  return {
    id: row.id,
    jurisdiction: row.jurisdiction,
    received_at: row.received_at,
    accepted_at: row.accepted_at,
    provisional_withholding_at: row.provisional_withholding_at,
    target_count: row.target_count,
    claimant: row.claimant_user_id
      ? {
          user_id: row.claimant_user_id,
          display_name: row.public_claimant_display_name ?? 'Voucha member',
        }
      : null,
  }
}
