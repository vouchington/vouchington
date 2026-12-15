import { TOPIC_MERGE_DESTINATION_INACTIVE } from '@modules/on-error/error-codes'
import { describe, expect, it, vi } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import { beginTransaction, createTestTopic, createTestUser } from '@voucha/test-helpers'
import { softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { commitTopicMergeClearingRatingMetrics } from '@voucha/test-helpers/topic-merge-rating-refresh-race'
import * as cache from '@services/entity-cache/invalidate-strict'
import * as listeners from '@queues/entity-listeners/enqueues'
import * as aliases from '@queues/rss-feed-maintenance/enqueues/topic-aliases'
import { topicMergeBookmarkRelationTables } from './merge-effects-bookmarks.mts'
import { processTopicMergeEffectsPage } from './merge-effects.mts'

describe('final topic merge effects', () => {
  it.each(['deleted', 'merged'])(
    'rejects a %s destination before final merge effects',
    async state => {
      const user = await createTestUser({ administrator: true })
      const source = await createTestTopic({ user })
      const destination = await createTestTopic({ user })
      if (state === 'deleted') {
        await softDeleteTopic(destination.id, user.id)
      } else {
        const target = await createTestTopic({ user })
        await commitTopicMergeClearingRatingMetrics(destination.id, target.id, user.id)
      }

      using invalidate = vi.spyOn(cache, 'invalidateResolvedTopicKeysStrict')
      using updateAliases = vi.spyOn(aliases, 'enqueueBulkTopicAliasesUpdate')
      using updateTopic = vi.spyOn(listeners, 'enqueueOnTopicUpdated')
      await using query = await beginTransaction()
      await expect(
        processTopicMergeEffectsPage(
          query,
          {
            id: uuidv7(),
            source_topic_id: source.id,
            source_slug: source.slug,
            destination_topic_id: destination.id,
            requested_by_id: user.id,
          },
          2 + topicMergeBookmarkRelationTables.length,
          { rowId: null, subjectId: null, objectId: null },
          1,
        ),
      ).rejects.toMatchObject({ code: TOPIC_MERGE_DESTINATION_INACTIVE, status: 500 })
      expect(invalidate).not.toHaveBeenCalled()
      expect(updateAliases).not.toHaveBeenCalled()
      expect(updateTopic).not.toHaveBeenCalled()
    },
  )
})
