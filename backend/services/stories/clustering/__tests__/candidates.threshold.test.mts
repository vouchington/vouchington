import { embeddingThresholdsConfig } from '@services/embeddings/thresholds'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import {
  createStoryClusteringItem,
  makeStoryClusteringVectors,
  readStoryRunCandidates,
  reserveStoryClusteringRun,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/story-clustering-fixture'
import { describe, expect, it } from 'vitest'

async function captureNeighbors() {
  const { unit, at } = makeStoryClusteringVectors()
  const { id: feedId } = await createTestRssFeed({})
  const near = await createStoryClusteringItem({ feedId, embedding: at(0.95) })
  const far = await createStoryClusteringItem({ feedId, embedding: at(0.8) })
  const item = await createStoryClusteringItem({ feedId, embedding: unit })
  const run = await reserveStoryClusteringRun(item)
  return {
    candidates: await readStoryRunCandidates(run.runId),
    near: { rssFeedItemId: near.itemId },
    far: { rssFeedItemId: far.itemId },
  }
}

describe('story clustering distance', () => {
  it('excludes the farther neighbor after lowering the distance threshold', async ({
    onTestFinished,
  }) => {
    await embeddingThresholdsConfig.waitForInitialization()
    const initial = await captureNeighbors()
    expect(initial.candidates).toEqual([initial.near, initial.far])
    onTestFinished(
      overrideDynamicConfigFieldsForTest(embeddingThresholdsConfig, { story_distance: 0.1 }),
    )
    const narrowed = await captureNeighbors()
    expect(narrowed.candidates).toEqual([narrowed.near])
  })
})
