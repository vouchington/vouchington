import { describe, expect, it } from 'vitest'
import { beginTransaction, createTestTopic } from '@voucha/test-helpers'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { createTestPostgresMultiWait } from '@voucha/test-helpers/postgres-multi-client-lock-observer'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { getTopicMergeClassifierArtifacts } from '@voucha/test-helpers/topic-merge-classifiers'
import {
  deactivateTopicMergeThreshold,
  updateTopicMergeMetrics,
} from '@voucha/test-helpers/topic-merge-cleanup'
import { hasTopicMergeRatingMetricRow } from '@voucha/test-helpers/topic-merge-rating-refresh-race'
import { processTopicMergeClassifierPage } from './merge-classifier-pages.mts'
import { deleteMergedTopicDerivedPage, derivedReferences } from './merge-derived.mts'

async function commitUpdateWhilePageWaits<Result>(
  holder: Awaited<ReturnType<typeof beginTransaction>>,
  queryMarker: string,
  runPage: () => Promise<Result>,
) {
  await using waits = await createTestPostgresMultiWait()
  const page = await waits.start(
    {
      holderProcessId: await getTestPostgresBackendProcessId(holder),
      pool: 'write',
      lock: { kind: 'transaction' },
      queryMarker,
      releaseHolder: () => holder[Symbol.asyncDispose](),
    },
    runPage,
  )
  await page.waitForLock()
  await holder.commit()
  return await page.operation
}

describe('topic merge cleanup when an update replaces the only selected tuple', () => {
  it('stays on topic metrics until the next page removes the replacement', async () => {
    const topic = await createTestTopic()
    const position = derivedReferences.findIndex(([table]) => table === 'topic_metrics')
    const runPage = () =>
      withCommittedPostgresTransactionForTest(query =>
        deleteMergedTopicDerivedPage(query, position, topic.id, 1),
      )
    await using holder = await beginTransaction()
    await updateTopicMergeMetrics(holder, topic.id)
    const first = await commitUpdateWhilePageWaits(holder, 'deleteMergedTopicDerivedPage', runPage)
    expect(first).toBe(true)
    await expect(hasTopicMergeRatingMetricRow(topic.id)).resolves.toBe(true)
    await runPage()
    await expect(hasTopicMergeRatingMetricRow(topic.id)).resolves.toBe(false)
  })

  it('stays on the threshold phase until the next page removes the deactivated revision', async () => {
    const { topicId, topicCandidateId, topicThresholdId } = await createClassifierFixture()
    const thresholdPhase = 2
    const runPage = () =>
      withCommittedPostgresTransactionForTest(query =>
        processTopicMergeClassifierPage(query, topicId, thresholdPhase, 1),
      )
    await using holder = await beginTransaction()
    await deactivateTopicMergeThreshold(holder, topicThresholdId)
    const first = await commitUpdateWhilePageWaits(
      holder,
      'processTopicMergeClassifierPage children',
      runPage,
    )
    expect(first).toEqual({ phase: thresholdPhase, hasMore: true })
    await expect(getTopicMergeClassifierArtifacts(topicCandidateId)).resolves.toMatchObject({
      thresholds: 1,
    })
    await runPage()
    await expect(getTopicMergeClassifierArtifacts(topicCandidateId)).resolves.toMatchObject({
      thresholds: 0,
    })
  })
})
