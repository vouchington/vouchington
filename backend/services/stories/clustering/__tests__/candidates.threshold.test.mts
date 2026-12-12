import { read } from '@data-stores/psql'
import { embeddingThresholdsConfig } from '@services/embeddings/thresholds'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import {
  createStoryClusteringItem,
  makeStoryClusteringVectors,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/story-clustering-fixture'
import { describe, expect, it } from 'vitest'
import { captureStoryClusteringCandidates } from '../candidates.mts'

describe('story clustering distance', () => {
  it('excludes a story neighbor when the distance threshold drops below its distance', async ({
    onTestFinished,
  }) => {
    await embeddingThresholdsConfig.waitForInitialization()
    const { unit, at } = makeStoryClusteringVectors()
    const { id: feedId } = await createTestRssFeed({})
    const neighbor = await createStoryClusteringItem({ feedId, embedding: at(0.8) })
    const item = await createStoryClusteringItem({ feedId, embedding: unit })
    const capture = () => captureStoryClusteringCandidates(read, item.subject)
    expect(await capture()).toEqual([{ kind: 'rss_feed_item', rssFeedItemId: neighbor.itemId }])
    onTestFinished(
      overrideDynamicConfigFieldsForTest(embeddingThresholdsConfig, { story_distance: 0.1 }),
    )
    expect(await capture()).toBeNull()
  })
})
