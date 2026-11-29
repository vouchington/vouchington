import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { processTopicMergePriorityPreflightPage } from '@services/topics/merge-priority-preflight'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

export async function runTopicMergePriorityPreflightCapacity(options: {
  limit: number
  operationId: string
  prioSource: string
  prioDestination: string
  prioSourceObjects: string[]
  prioDestinationObjects: string[]
  priorityTopicIds: string[]
}): Promise<void> {
  const {
    limit,
    operationId,
    prioSource,
    prioDestination,
    prioSourceObjects,
    prioDestinationObjects,
    priorityTopicIds,
  } = options
  const scenario = 'topic-merge-priority-preflight-at-cap'
  registerScenarioContract(scenario, {
    expectations: [
      { kind: 'noSeqScan', relation: 'relation__topic__category__topic' },
      {
        kind: 'usesIndexes',
        indexes: ['relation__topic__category__topic_pkey'],
        queryContains: 'FROM relation__topic__category__topic p',
        noSort: true,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'relation__topic__category__topic',
        max: limit,
        captureIndex: 0,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'relation__topic__category__topic',
        max: 6,
        captureIndex: 1,
      },
      { kind: 'noSeqScan', relation: 'topics' },
      {
        kind: 'usesIndexes',
        indexes: ['topics_pkey'],
        queryContains: 'FROM topics p',
        noSort: true,
      },
      { kind: 'maxProcessedRows', relation: 'topics', max: limit, captureIndex: 2 },
      { kind: 'maxProcessedRows', relation: 'topics', max: 5, captureIndex: 3 },
      { kind: 'custom', name: 'topicMergePriorityCursorSeek' },
    ],
  })

  await runAndCapture(
    scenario,
    async () => {
      await using query = await beginTransaction()
      const compositeArgs = [prioSource, prioDestination]
      const first = await processTopicMergePriorityPreflightPage(
        query,
        operationId,
        compositeArgs,
        0,
        null,
        null,
        limit,
      )
      assert.deepEqual(first, {
        hasMore: true,
        cursorPageKey: prioSource,
        cursorRowKey: prioSourceObjects[limit - 1]!,
        conflict: false,
      })
      const continuation = await processTopicMergePriorityPreflightPage(
        query,
        operationId,
        compositeArgs,
        0,
        first.cursorPageKey,
        first.cursorRowKey,
        limit,
      )
      assert.deepEqual(continuation, {
        hasMore: false,
        cursorPageKey: prioDestination,
        cursorRowKey: prioDestinationObjects.at(-1)!,
        conflict: false,
      })
      const singleFirst = await processTopicMergePriorityPreflightPage(
        query,
        operationId,
        priorityTopicIds,
        17,
        null,
        null,
        limit,
      )
      assert.deepEqual(singleFirst, {
        hasMore: true,
        cursorPageKey: priorityTopicIds[limit - 1]!,
        cursorRowKey: priorityTopicIds[limit - 1]!,
        conflict: false,
      })
      const singleCont = await processTopicMergePriorityPreflightPage(
        query,
        operationId,
        priorityTopicIds,
        17,
        singleFirst.cursorPageKey,
        singleFirst.cursorRowKey,
        limit,
      )
      assert.deepEqual(singleCont, {
        hasMore: false,
        cursorPageKey: priorityTopicIds.at(-1)!,
        cursorRowKey: priorityTopicIds.at(-1)!,
        conflict: false,
      })
      await query.rollback()
    },
    undefined,
    [
      'processTopicMergePriorityPreflightPage raw page first',
      'processTopicMergePriorityPreflightPage raw page single-key continuation',
      'processTopicMergePriorityPreflightPage raw page composite continuation',
    ],
  )
}
