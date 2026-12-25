import { describe, expect, it } from 'vitest'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import {
  createStoryClusteringItem,
  readItemStoryId,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/story-clustering-fixture'
import { attemptStoryClusteringSelfPair } from '@voucha/test-helpers/story-clustering-membership'

describe('createStoryFromPair (real PG)', () => {
  it('throws when the write falls short although both founders are still eligible', async () => {
    const feed = await createTestRssFeed({})
    const item = await createStoryClusteringItem({ feedId: feed.id })

    await expect(attemptStoryClusteringSelfPair(item.itemId, item.inputSha256)).rejects.toThrow(
      'Story clustering could not assign both founding members',
    )
    await expect(readItemStoryId(item.itemId)).resolves.toBeNull()
  })
})
