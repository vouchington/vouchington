import type { QueryOptions } from '@data-stores/psql/types'
import { read } from '@data-stores/psql'
import { buildPageInfo, decodeScopedUuidCursor } from '@modules/pagination'
import { clampLimit } from '@services/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import sql from 'sql-template-strings'
import type { MembershipChange } from './types.mts'

export async function getMembershipHistory(
  userId: string,
  options: QueryOptions & { limit?: number; after?: string | null } = {},
): Promise<{ results: MembershipChange[]; page_info: PageInfo }> {
  const limit = Math.floor(clampLimit(options.limit, 25, 100))
  const scope = `membership-history:user:${userId}:id-desc`
  const cursor = options.after
    ? decodeScopedUuidCursor(options.after, scope, 'Invalid membership history cursor')
    : null
  const query = sql`/* getMembershipHistory */
    WITH page AS (
      SELECT id, membership_id, user_id, change_type, from_membership_product_id,
        to_membership_product_id, cancelled_at, expired_at, past_due_at, paused_at,
        should_cancel_at_period_end, changed_by_id, note, membership_change_replay_key_id, created_at
      -- no-mistakes-disable-next-line postgres-required-predicates: account history includes every retained month, including held history.
      FROM membership_changes
      WHERE user_id = ${userId}`
  if (cursor) query.append(sql` AND id < ${cursor.id}::uuid`)
  query.append(sql`
      ORDER BY id DESC LIMIT ${limit + 1}
    )
    SELECT
      membership_change.id,
      membership_change.membership_id,
      membership_change.user_id,
      membership_change.change_type,
      from_product.plan AS from_plan,
      to_product.plan AS to_plan,
      membership_change.from_membership_product_id AS from_sku_id,
      membership_change.to_membership_product_id AS to_sku_id,
      membership_change.cancelled_at,
      membership_change.expired_at,
      membership_change.past_due_at,
      membership_change.paused_at,
      membership_change.should_cancel_at_period_end,
      membership_change.changed_by_id,
      membership_change.note,
      replay.stripe_event_id,
      replay.membership_provider_evidence_record_id,
      membership_change.created_at
    FROM page membership_change
    LEFT JOIN membership_change_replay_keys replay ON replay.id = membership_change.membership_change_replay_key_id
    LEFT JOIN membership_products from_product ON from_product.id = membership_change.from_membership_product_id
    LEFT JOIN membership_products to_product ON to_product.id = membership_change.to_membership_product_id
    ORDER BY membership_change.id DESC`)
  const { rows } = await read<MembershipChange>(query, options)
  const hasNextPage = rows.length > limit
  const results = rows.slice(0, limit)
  return {
    results,
    page_info: buildPageInfo(results, {
      hasNextPage,
      getCursor: change => ({ id: change.id, scope }),
    }),
  }
}
