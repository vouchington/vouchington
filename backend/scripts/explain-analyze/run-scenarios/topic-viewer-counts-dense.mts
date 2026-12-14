import { getTopicsWorkLimit, topicsWorkConfig } from '@services/topics/work-limits'
import { getTopicViewerCounts } from '@services/topics/metrics'
import { viewerAliasIndexRead } from '../plan-custom/topic-viewer-bounded-inputs.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import {
  getDenseTopicViewerCounts,
  TOPIC_VIEWER_INPUT_CAP,
  DENSE_TOPIC_VIEWER_TOPIC_ID,
  seedDenseTopicViewerCounts,
} from '../seed-data/topic-viewer-counts-dense.mts'

export async function runDenseTopicViewerCountsScenario(): Promise<void> {
  await topicsWorkConfig.waitForInitialization()
  if (getTopicsWorkLimit('viewer_count_input_cap') !== TOPIC_VIEWER_INPUT_CAP)
    throw new Error('Dense topic viewer fixture requires its declared full input budget')
  await seedDenseTopicViewerCounts()
  registerScenarioContract('topic-viewer-counts-dense', {
    expectations: [
      { kind: 'maxBitmapIndexRows', max: 5_000 },
      { kind: 'maxProcessedRows', relation: 'relation__post__category__topic', max: 1_500 },
      { kind: 'maxProcessedRows', relation: 'relation__post__category__topic_alias', max: 1_000 },
      { kind: 'maxProcessedRows', relation: 'posts', max: 7_000 },
      { kind: 'maxProcessedRows', relation: 'post_review_topic_ratings', max: 2_001 },
      { kind: 'maxProcessedRows', relation: 'post_experience_topics', max: 2_001 },
      viewerAliasIndexRead,
      { kind: 'custom', name: 'topicViewerBoundedInputs' },
    ],
    seededRows: {
      relation__post__category__topic: 70_100,
      relation__post__category__topic_alias: 31_000,
      post_review_topic_ratings: 11_001,
      post_experience_topics: 11_000,
    },
    crossPartition: {
      relation__post__category__topic:
        'Dense topic viewer counts follow candidate topic relations across posts.',
      posts: 'Dense topic attachments span the seeded post id ranges.',
    },
  })
  await runAndCapture('topic-viewer-counts-dense', async () => {
    const counts = await getTopicViewerCounts(seedUser, DENSE_TOPIC_VIEWER_TOPIC_ID)
    const expected = getDenseTopicViewerCounts()
    if (JSON.stringify(counts) !== JSON.stringify(expected)) {
      throw new Error(
        `Dense topic viewer counts returned ${JSON.stringify(counts)}; expected ${JSON.stringify(expected)}`,
      )
    }
  })
}
