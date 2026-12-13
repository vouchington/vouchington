import { listHardDeleteRssFeedNextPages } from './hard-delete-next-page.mts'
import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import {
  uniquePublicationKeys,
  type PublicationCapturedKey,
} from '@services/post-publication/captured-keys'
import { enqueueCapturedPublicationChangeAfterCommit } from '@services/post-publication/direct-capture'
import { getPostPublicationWorkLimit } from '@services/post-publication/work-limits'
import type { RssFeedHardDeleteChildPhase } from '@queues/rss-feed-maintenance/types'
import { lockHardDeleteRssFeedChildRows } from './hard-delete-child-rows.mts'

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
    const rows = await lockHardDeleteRssFeedChildRows(query, rssFeedId, phase, limit)
    if (expectedCursor !== undefined && rows[0]?.id !== expectedCursor) {
      return { removed: 0, hasMore: false }
    }
    if (rows.length > 0) {
      const ids = rows.map(row => row.id)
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
          ? ids.map(uuidValue => ({ kind: 'identity_rss_feed' as const, uuidValue }))
          : []),
      ])
      if (phase === 'canonical_redirects' || phase === 'user_import_rows') {
        await query(
          phase === 'canonical_redirects'
            ? `/* hardDeleteRssFeedChildPage:clearReference */
        UPDATE rss_feeds SET canonical_rss_feed_id = NULL
        WHERE canonical_rss_feed_id = $1::uuid AND id = ANY($2::uuid[])`
            : `/* hardDeleteRssFeedChildPage:clearReference */
        UPDATE user_rss_feed_import_rows SET rss_feed_id = NULL
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])`,
          [rssFeedId, ids],
        )
      } else {
        await query(
          phase === 'setting_changes'
            ? `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM rss_feed_setting_changes
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])`
            : phase === 'crawls'
              ? `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM rss_feed_crawls
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[]) AND id > $1::uuid`
              : phase === 'community_list_feeds'
                ? `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM community_list_rss_feeds
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])`
                : phase === 'curated_asides'
                  ? `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM curated_aside_items
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])`
                  : phase === 'user_import_requests'
                    ? `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM user_import_requests
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])`
                    : `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM rss_feed_categories
        WHERE rss_feed_id = $1::uuid AND category_identity_id = ANY($2::uuid[])`,
          [rssFeedId, ids],
        )
      }
      if (keys.length > 0)
        enqueueCapturedPublicationChangeAfterCommit(query, {
          scope: { type: 'rss_feed', rssFeedId },
          reason: 'rss_feed_source_changed',
          scopeStart: false,
          keys,
        })
    }
    // oxlint-disable-next-line no-mistakes/pagination-no-exact-limit-has-next -- This bounded delete confirms completion with an empty continuation to avoid locking a lookahead row.
    return { removed: rows.length, hasMore: rows.length === limit }
  })
}
