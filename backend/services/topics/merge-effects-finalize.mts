import { TOPIC_MERGE_DESTINATION_INACTIVE } from '@modules/on-error/error-codes'
import { createCodedError } from '@vouchington/sentry'
import type { TopicMergeOperationRow } from './merge-operation-types.mts'
import type { TransactionQuery } from '@data-stores/psql'
import { invalidateResolvedTopicKeysStrict } from '@services/entity-cache/invalidate-strict'
import { enqueueOnTopicUpdated } from '@queues/entity-listeners/enqueues'
import { enqueueBulkTopicAliasesUpdate } from '@queues/rss-feed-maintenance/enqueues/topic-aliases'
import { normalizeKey } from '@ts-shared/utils/strings'

export type TopicMergeEffectsOperation = Pick<
  TopicMergeOperationRow,
  'id' | 'source_topic_id' | 'source_slug' | 'destination_topic_id' | 'requested_by_id'
>

/** Runs after the source redirect commits, before the operation reports completed. */
export async function finalizeTopicMergeEffects(
  query: TransactionQuery,
  operation: TopicMergeEffectsOperation,
): Promise<void> {
  const {
    source_topic_id: sourceId,
    destination_topic_id: destinationId,
    requested_by_id: mergerId,
  } = operation
  const { rows } = await query<{ slug: string }>(
    `/* finalizeTopicMergeEffects */ SELECT slug FROM topics
      WHERE id = $1 AND deleted_at IS NULL AND merged_into_topic_id IS NULL`,
    [destinationId],
  )
  const destination = rows[0]
  if (!destination) {
    throw createCodedError(
      500,
      'Reserved topic merge destination is inactive',
      TOPIC_MERGE_DESTINATION_INACTIVE,
    )
  }
  await invalidateResolvedTopicKeysStrict([
    sourceId,
    normalizeKey(operation.source_slug),
    destinationId,
    normalizeKey(destination.slug),
  ])
  await Promise.all([
    enqueueBulkTopicAliasesUpdate([sourceId, destinationId]),
    enqueueOnTopicUpdated(sourceId, mergerId),
    enqueueOnTopicUpdated(destinationId, mergerId),
  ])
}
