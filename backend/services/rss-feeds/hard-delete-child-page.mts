import { invalidate } from '@services/entity-cache/invalidate'
import { listHardDeleteRssFeedNextPages } from './hard-delete-next-page.mts'
import {
  registerPostCommitAction,
  runWithTransaction,
  type TransactionQuery,
} from '@data-stores/psql'
import {
  uniquePublicationKeys,
  type PublicationCapturedKey,
} from '@services/post-publication/captured-keys'
import { enqueueCapturedPublicationChangeAfterCommit } from '@services/post-publication/direct-capture'
import { getPostPublicationWorkLimit } from '@services/post-publication/work-limits'
import type { RssFeedHardDeleteChildPhase } from '@queues/rss-feed-maintenance/types'
import { listHardDeleteRssFeedChildRows } from './hard-delete-child-rows.mts'

const childPhases = {
  setting_changes: true,
  crawls: true,
  community_list_feeds: true,
  curated_asides: true,
  user_import_requests: true,
  feed_categories: true,
  canonical_redirects: true,
  user_import_rows: true,
} satisfies Record<RssFeedHardDeleteChildPhase, true>

type ChangedChild = {
  id: string
  topic_id?: string | null
  community_id?: string | null
  user_id?: string | null
}

async function mutateChildren(
  query: TransactionQuery,
  phase: RssFeedHardDeleteChildPhase,
  rssFeedId: string,
  ids: string[],
) {
  const values = [rssFeedId, ids]
  switch (phase) {
    case 'setting_changes':
      return query<ChangedChild>(
        `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM rss_feed_setting_changes
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])
        RETURNING id`,
        values,
      )
    case 'crawls':
      return query<ChangedChild>(
        `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM rss_feed_crawls
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[]) AND id > $1::uuid
        RETURNING id`,
        values,
      )
    case 'community_list_feeds':
      return query<ChangedChild>(
        `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM community_list_rss_feeds
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])
        RETURNING id, community_id`,
        values,
      )
    case 'curated_asides':
      return query<ChangedChild>(
        `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM curated_aside_items
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])
        RETURNING id, topic_id, community_id`,
        values,
      )
    case 'user_import_requests':
      return query<ChangedChild>(
        `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM user_import_requests
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])
        RETURNING id, user_id`,
        values,
      )
    case 'feed_categories':
      return query<ChangedChild>(
        `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM rss_feed_categories
        WHERE rss_feed_id = $1::uuid AND category_identity_id = ANY($2::uuid[])
        RETURNING category_identity_id AS id, topic_id`,
        values,
      )
    case 'canonical_redirects':
      return query<ChangedChild>(
        `/* hardDeleteRssFeedChildPage:clearReference */
        UPDATE rss_feeds SET canonical_rss_feed_id = NULL
        WHERE canonical_rss_feed_id = $1::uuid AND id = ANY($2::uuid[])
        RETURNING id, topic_id`,
        values,
      )
    case 'user_import_rows':
      return query<ChangedChild>(
        `/* hardDeleteRssFeedChildPage:clearReference */
        UPDATE user_rss_feed_import_rows SET rss_feed_id = NULL
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])
        RETURNING id`,
        values,
      )
  }
}

/** One bounded, committed page of child rows that would otherwise cascade at parent DELETE. */
export async function hardDeleteRssFeedChildPage(
  rssFeedId: string,
  phase: RssFeedHardDeleteChildPhase,
  expectedCursor?: string,
  options: { query?: TransactionQuery } = {},
): Promise<{ removed: number; hasMore: boolean }> {
  if (!Object.hasOwn(childPhases, phase))
    throw new TypeError(`Unsupported RSS feed hard-delete phase ${phase}`)

  const limit = getPostPublicationWorkLimit('rss_feed_hard_delete_capture_batch_size')
  return runWithTransaction(options.query, async (query: TransactionQuery) => {
    const feed = await query<{ id: string }>(
      `/* hardDeleteRssFeedChildPage:feed */
    SELECT id FROM rss_feeds WHERE id = $1::uuid AND hard_delete_requested_at IS NOT NULL`,
      [rssFeedId],
    )
    if (feed.rows.length === 0) {
      return { removed: 0, hasMore: false }
    }
    if (expectedCursor !== undefined) {
      const current = (await listHardDeleteRssFeedNextPages([rssFeedId], { query }))[0]
      if (current?.phase !== phase || current.cursor !== expectedCursor) {
        return { removed: 0, hasMore: false }
      }
    }
    const candidates = await listHardDeleteRssFeedChildRows(query, rssFeedId, phase, limit)
    if (expectedCursor !== undefined && candidates[0]?.id !== expectedCursor) {
      return { removed: 0, hasMore: false }
    }
    if (candidates.length === 0) return { removed: 0, hasMore: false }
    const ids = candidates.map(row => row.id)
    const { rows } = await mutateChildren(query, phase, rssFeedId, ids)
    if (rows.length > 0) {
      if (phase === 'community_list_feeds') {
        const communityIds = rows.flatMap(row => (row.community_id ? [row.community_id] : []))
        registerPostCommitAction(query, () =>
          invalidate.community_list_item_counts(...communityIds),
        )
      }
      const keys: PublicationCapturedKey[] = uniquePublicationKeys([
        ...rows.flatMap(row =>
          row.topic_id ? [{ kind: 'impact_topic' as const, uuidValue: row.topic_id }] : [],
        ),
        ...rows.flatMap(row =>
          row.community_id
            ? [{ kind: 'impact_community' as const, uuidValue: row.community_id }]
            : [],
        ),
        ...rows.flatMap(row =>
          row.user_id ? [{ kind: 'identity_author' as const, uuidValue: row.user_id }] : [],
        ),
        ...(phase === 'canonical_redirects'
          ? rows.map(({ id: uuidValue }) => ({ kind: 'identity_rss_feed' as const, uuidValue }))
          : []),
      ])
      if (keys.length > 0)
        enqueueCapturedPublicationChangeAfterCommit(query, {
          scope: { type: 'rss_feed', rssFeedId },
          reason: 'rss_feed_source_changed',
          scopeStart: false,
          keys,
        })
    }
    // oxlint-disable-next-line no-mistakes/pagination-no-exact-limit-has-next -- This bounded delete confirms completion with an empty continuation to avoid reading a lookahead row.
    return { removed: rows.length, hasMore: candidates.length === limit }
  })
}
