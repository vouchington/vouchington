import { recordModeratorAction } from '@services/moderator-actions'
import {
  read,
  runWithTransaction,
  type QueryOptions,
  type TransactionQuery,
} from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { decodeCursor, buildPageInfo, isScoreCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import type { PrivateUser } from '@services/users/types'
import { currentUserCanManageRssFeedCategories } from './authorization.mts'
import { assignCategoryInTransaction } from './assign-unmapped-category.mts'
import { registerRssCategoryIdentities } from './category-identities.mts'

export type UnmappedCategoryStatus = 'pending' | 'rejected' | 'all'

type UnmappedCategory = {
  category_text: string
  item_count: number
  rejected: boolean
}

export type GetUnmappedCategoriesOptions = QueryOptions & {
  status?: UnmappedCategoryStatus
  limit?: number
  after?: string
}

export type GetUnmappedCategoriesResult = {
  results: UnmappedCategory[]
  page_info: PageInfo
}

export async function getUnmappedRssFeedItemCategories(
  options: GetUnmappedCategoriesOptions = {},
): Promise<GetUnmappedCategoriesResult> {
  const status = options.status ?? 'pending'
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100)

  let cursorScore: number | null = null
  let cursorId: string | null = null
  if (options.after) {
    const cursor = decodeCursor(options.after)
    assert(isScoreCursor(cursor), 400, 'Invalid cursor format')
    cursorScore = cursor.score
    cursorId = cursor.id
  }

  const cursorFilter =
    cursorScore !== null && cursorId !== null
      ? // Keep the tied count in the planner's estimate and exclude the exact cursor pair.
        sql` AND ROW(-c.item_count, c.category_text) >= ROW(-${cursorScore}::bigint, ${cursorId})
        AND ROW(c.item_count, c.category_text) <> ROW(${cursorScore}::bigint, ${cursorId})`
      : sql``
  const bucket = (rejected: boolean) =>
    sql`SELECT c.category_text, c.item_count::int AS item_count, c.rejected_at IS NOT NULL AS rejected
      FROM rss_feed_item_unmapped_category_counts c
      WHERE `
      .append(rejected ? 'c.rejected_at IS NOT NULL' : 'c.rejected_at IS NULL')
      .append(cursorFilter)
      .append(sql` ORDER BY (-c.item_count) ASC, c.category_text ASC LIMIT ${limit + 1}`)

  // Each status owns a partial rank index. The staff "all" list merges the two bounded index
  // walks instead of sorting every triage row.
  const query =
    status === 'all'
      ? sql`/* getUnmappedRssFeedItemCategories */
        SELECT category_text, item_count, rejected
        FROM ((`
          .append(bucket(false))
          .append(sql`) UNION ALL (`)
          .append(bucket(true)).append(sql`)) merged
        ORDER BY (-item_count) ASC, category_text ASC LIMIT ${limit + 1}`)
      : sql`/* getUnmappedRssFeedItemCategories */ `.append(bucket(status === 'rejected'))

  const { rows } = await read(query, options)
  const hasNextPage = rows.length > limit
  const results = (rows as UnmappedCategory[]).slice(0, limit)

  return {
    results,
    page_info: buildPageInfo(results, {
      hasNextPage,
      getCursor: item => ({ score: item.item_count, id: item.category_text }),
    }),
  }
}

export async function rejectRssFeedItemCategory(
  currentUser: PrivateUser,
  categoryText: string,
): Promise<void> {
  assert(currentUserCanManageRssFeedCategories(currentUser), 403, 'Forbidden')
  const normalized = categoryText.trim().toLowerCase()
  assert(normalized, 422, 'category_text is required')
  return runWithTransaction(undefined, async (query: TransactionQuery) => {
    // ast-grep-ignore: no-three-sequential-awaits -- registerRssCategoryIdentities creates the identity read by the rejection INSERT SELECT; recordModeratorAction consumes the INSERT rowCount
    await registerRssCategoryIdentities([normalized], query)
    const { rowCount } = await query(sql`/* rejectRssFeedItemCategory */
    INSERT INTO rss_feed_item_unmapped_category_counts AS triage
      (category_identity_id, category_text, item_count, rejected_at, rejected_by_id)
    SELECT id, category_text, 0, CURRENT_TIMESTAMP, ${currentUser.id} FROM rss_category_identities
    WHERE category_text = ${normalized}
    ON CONFLICT (category_identity_id) DO UPDATE
    SET rejected_at = EXCLUDED.rejected_at, rejected_by_id = EXCLUDED.rejected_by_id
    WHERE triage.rejected_at IS NULL
  `)
    await recordModeratorAction(
      currentUser.id,
      {
        actionType: 'rss_category_reject',
        rssCategoryText: normalized,
        metadata: { before: { rejected: !rowCount }, after: { rejected: true } },
      },
      { query },
    )
  })
}

export async function unrejectRssFeedItemCategory(
  currentUser: PrivateUser,
  categoryText: string,
): Promise<void> {
  assert(currentUserCanManageRssFeedCategories(currentUser), 403, 'Forbidden')
  const normalized = categoryText.trim().toLowerCase()
  assert(normalized, 422, 'category_text is required')
  return runWithTransaction(undefined, async (query: TransactionQuery) => {
    const { rowCount } = await query(sql`/* unrejectRssFeedItemCategory */
    MERGE INTO rss_feed_item_unmapped_category_counts AS triage
    USING (SELECT id FROM rss_category_identities WHERE category_text = ${normalized}) AS identity
    ON triage.category_identity_id = identity.id
    WHEN MATCHED AND triage.rejected_at IS NOT NULL AND triage.item_count = 0 THEN DELETE
    WHEN MATCHED AND triage.rejected_at IS NOT NULL THEN
      UPDATE SET rejected_at = NULL, rejected_by_id = NULL
  `)
    await recordModeratorAction(
      currentUser.id,
      {
        actionType: 'rss_category_unreject',
        rssCategoryText: normalized,
        metadata: { before: { rejected: Boolean(rowCount) }, after: { rejected: false } },
      },
      { query },
    )
  })
}

export async function assignRssFeedItemCategoryToTopic(
  currentUser: PrivateUser,
  { categoryText, topicId }: { categoryText: string; topicId: string },
): Promise<{ updated: number }> {
  assert(currentUserCanManageRssFeedCategories(currentUser), 403, 'Forbidden')
  const normalized = categoryText.trim().toLowerCase()
  assert(normalized, 422, 'category_text is required')
  assert(topicId, 422, 'topic_id is required')

  return runWithTransaction(undefined, async query => {
    const { updated } = await assignCategoryInTransaction(
      currentUser.id,
      topicId,
      normalized,
      query,
    )
    await recordModeratorAction(
      currentUser.id,
      {
        actionType: 'rss_category_assign',
        topicId,
        rssCategoryText: normalized,
        metadata: { after: { updated } },
      },
      { query },
    )
    return { updated }
  })
}
