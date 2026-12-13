import type { TransactionQuery } from '@data-stores/psql'

export async function updateTopicMergeMetrics(query: TransactionQuery, topicId: string) {
  await query(
    `/* updateTopicMergeMetrics */ UPDATE topic_metrics SET ratings__updated_at = CURRENT_TIMESTAMP
      WHERE topic_id = $1::uuid`,
    [topicId],
  )
}

export async function deactivateTopicMergeThreshold(query: TransactionQuery, thresholdId: string) {
  await query(
    `/* deactivateTopicMergeThreshold */ UPDATE classifier_candidate_thresholds
      SET deactivated_at = CURRENT_TIMESTAMP WHERE id = $1::uuid`,
    [thresholdId],
  )
}
