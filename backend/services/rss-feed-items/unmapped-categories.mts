import { recordModeratorAction } from '@services/moderator-actions'
import { read, runWithTransaction, type TransactionQuery } from '@data-stores/psql'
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

export type GetUnmappedCategoriesOptions = {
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

  // pending walks rss_feed_item_unmapped_category_counts directly on BIGINT item_count DESC
  // (idx_rss_feed_item_unmapped_category_counts__rank); rejected/all cover rejected rows too.
  const query =
    status === 'pending'
      ? sql`/* getUnmappedRssFeedItemCategories */
          SELECT identity.category_text, c.item_count::int AS item_count, FALSE AS rejected
          FROM rss_feed_item_unmapped_category_counts c
          JOIN rss_category_identities identity ON identity.id = c.category_identity_id
          WHERE NOT EXISTS (
            SELECT 1 FROM rss_feed_item_category_rejections r
            WHERE r.category_identity_id = c.category_identity_id
          )`
      : status === 'rejected'
        ? sql`/* getUnmappedRssFeedItemCategories */
            SELECT identity.category_text, COALESCE(g.item_count, 0)::int AS item_count, TRUE AS rejected
            FROM rss_feed_item_category_rejections r
            LEFT JOIN rss_feed_item_unmapped_category_counts g ON g.category_identity_id = r.category_identity_id
            JOIN rss_category_identities identity ON identity.id = r.category_identity_id
            WHERE TRUE`
        : sql`/* getUnmappedRssFeedItemCategories */
            SELECT identity.category_text, base.item_count::int AS item_count, base.rejected
            FROM (
              SELECT c.category_identity_id, c.item_count, FALSE AS rejected
              FROM rss_feed_item_unmapped_category_counts c
              WHERE NOT EXISTS (
                SELECT 1 FROM rss_feed_item_category_rejections r2
                WHERE r2.category_identity_id = c.category_identity_id
              )
              UNION ALL
              SELECT r.category_identity_id, COALESCE(g.item_count, 0) AS item_count, TRUE AS rejected
              FROM rss_feed_item_category_rejections r
              LEFT JOIN rss_feed_item_unmapped_category_counts g ON g.category_identity_id = r.category_identity_id
            ) base
            JOIN rss_category_identities identity ON identity.id = base.category_identity_id
            WHERE TRUE`

  if (cursorScore !== null && cursorId !== null) {
    query.append(
      status === 'pending'
        ? sql` AND c.item_count <= ${cursorScore}::bigint AND (c.item_count < ${cursorScore}::bigint OR identity.category_text > ${cursorId})`
        : status === 'rejected'
          ? sql` AND (COALESCE(g.item_count, 0) < ${cursorScore}::bigint OR (COALESCE(g.item_count, 0) = ${cursorScore}::bigint AND identity.category_text > ${cursorId}))`
          : sql` AND (base.item_count < ${cursorScore}::bigint OR (base.item_count = ${cursorScore}::bigint AND identity.category_text > ${cursorId}))`,
    )
  }
  query.append(
    status === 'pending'
      ? sql` ORDER BY c.item_count DESC, identity.category_text ASC LIMIT ${limit + 1}`
      : status === 'rejected'
        ? sql` ORDER BY COALESCE(g.item_count, 0) DESC, identity.category_text ASC LIMIT ${limit + 1}`
        : sql` ORDER BY base.item_count DESC, identity.category_text ASC LIMIT ${limit + 1}`,
  )

  // no-mistakes-disable-next-line postgres-bounded-statements -- Reads preaggregated counts and keyed rejections for the requested status, then applies the score cursor and page limit. A branch-local cutoff could hide the highest-ranked categories or lose continuation rows.
  const { rows } = await read(query)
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
    INSERT INTO rss_feed_item_category_rejections (category_identity_id, created_by_id)
    SELECT id, ${currentUser.id} FROM rss_category_identities
    WHERE category_text = ${normalized}
    ON CONFLICT (category_identity_id) DO NOTHING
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
    DELETE FROM rss_feed_item_category_rejections rejection
    USING rss_category_identities identity
    WHERE rejection.category_identity_id = identity.id
      AND identity.category_text = ${normalized}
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
