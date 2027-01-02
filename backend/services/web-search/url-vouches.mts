import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getSearchSetting } from './config.mts'
import type { UrlVouchSummary } from './types.mts'

type Row = UrlVouchSummary & { url_id: string }

/**
 * Counting stops one vouch past the cap, so a popular page costs no more than the cap. The viewer's
 * own vouch is found by key, so the cap never hides it. Suspended members do not use up the cap.
 * A signed-in viewer must see their own vouch at once, so their read uses the primary.
 */
export async function getUrlVouchSummaries(
  currentUserId: string | null,
  urlIds: readonly string[],
): Promise<Map<string, UrlVouchSummary>> {
  if (urlIds.length === 0) return new Map()
  const run = currentUserId ? write : read
  const cap = getSearchSetting('vouch_count_cap')
  const { rows } = await run<Row>(sql`/* getUrlVouchSummaries */
    SELECT requested.id AS url_id, LEAST(vouches.people, ${cap}::int) AS count,
      vouches.total > ${cap}::int AS count_capped,
      (
        SELECT own.object_id FROM relation__user__vouch__url own
        WHERE own.subject_id = ${currentUserId}::uuid AND own.object_id = ANY(page.address_ids)
          AND own.deleted_at IS NULL
        LIMIT 1
      ) AS viewer_vouch_url_id
    FROM urls requested
    CROSS JOIN LATERAL (
      SELECT ARRAY(
        -- no-mistakes-disable-next-line postgres-bounded-statements -- Both filters are keyed to one page. Leaving out an address would drop its vouches and could hide the viewer's own.
        SELECT address.id FROM urls address
        WHERE address.id = COALESCE(requested.canonical_url_id, requested.id)
          OR address.canonical_url_id = COALESCE(requested.canonical_url_id, requested.id)
      ) AS address_ids
    ) page
    CROSS JOIN LATERAL (
      SELECT COUNT(DISTINCT counted.subject_id)::int AS people, COUNT(*) AS total
      FROM (
        SELECT vouch.subject_id
        FROM relation__user__vouch__url vouch
        JOIN users voucher ON voucher.id = vouch.subject_id
        WHERE vouch.object_id = ANY(page.address_ids)
          AND vouch.deleted_at IS NULL AND voucher.deleted_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM user_suspensions
            WHERE user_id = voucher.id AND lifted_at IS NULL
          )
        LIMIT ${cap + 1}
      ) counted
    ) vouches
    WHERE requested.id = ANY(${[...new Set(urlIds)]}::uuid[])`)
  return new Map(rows.map(({ url_id, ...summary }) => [url_id, summary]))
}
