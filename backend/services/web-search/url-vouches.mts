import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { UrlVouchSummary } from './types.mts'

type Row = UrlVouchSummary & { url_id: string }

/** A signed-in viewer must see their own vouch at once, so their read uses the primary. */
export async function getUrlVouchSummaries(
  currentUserId: string | null,
  urlIds: readonly string[],
): Promise<Map<string, UrlVouchSummary>> {
  if (urlIds.length === 0) return new Map()
  const run = currentUserId ? write : read
  const { rows } = await run<Row>(sql`/* getUrlVouchSummaries */
    SELECT requested.id AS url_id, vouches.count, vouches.viewer_vouch_url_id
    FROM urls requested
    CROSS JOIN LATERAL (
      SELECT COUNT(DISTINCT vouch.subject_id)::int AS count,
        (ARRAY_AGG(vouch.object_id) FILTER (WHERE vouch.subject_id = ${currentUserId}))[1]
          AS viewer_vouch_url_id
      FROM urls address
      JOIN relation__user__vouch__url vouch ON vouch.object_id = address.id
      JOIN users voucher ON voucher.id = vouch.subject_id
      WHERE (
          address.id = COALESCE(requested.canonical_url_id, requested.id)
          OR address.canonical_url_id = COALESCE(requested.canonical_url_id, requested.id)
        )
        AND vouch.deleted_at IS NULL AND voucher.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM user_suspensions
          WHERE user_id = voucher.id AND lifted_at IS NULL
        )
    ) vouches
    WHERE requested.id = ANY(${[...new Set(urlIds)]}::uuid[])`)
  return new Map(
    rows.map(({ url_id, count, viewer_vouch_url_id }) => [url_id, { count, viewer_vouch_url_id }]),
  )
}
