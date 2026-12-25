import type { TransactionQuery } from '@data-stores/psql'
import type { TopicMergeOperationRow } from './merge-operation-types.mts'
import { buildElectionStatsUpdateQuery } from '@services/elections-votes/shared/vote-stats-update-query'
import { TOPIC_ELECTION_CONFIG } from '@services/elections-votes/topic/config'
import { recordTopicMergePublicationChange } from '@services/post-publication/capture-topic-merge'
import { setTopicExperienceFacet } from './experience-facet.mts'

/** The redirect is the last domain mutation, after every bounded reference and metric page. */
export async function finalizeTopicMergeDomain(
  query: TransactionQuery,
  operation: TopicMergeOperationRow,
): Promise<boolean> {
  // A canonical refresh can commit after a bounded metric page. Rebuild scratch
  // if its reconciliation moved.
  if (operation.metric_rating_revision === null)
    throw new Error('Topic merge rating revision was not captured')
  const { rows } = await query<{ revision: string }>(
    `/* checkTopicMergeRatingRevision */ SELECT ratings__revision::text AS revision
      FROM topic_metrics WHERE topic_id = $1::uuid`,
    [operation.destination_topic_id],
  )
  if ((rows[0]?.revision ?? '0') !== operation.metric_rating_revision) return false
  await finalizeTopicMergeProjection(query, operation)
  // Every moved reference now belongs to the destination; the committed redirect starts direct
  // publication effects after this page commits.
  recordTopicMergePublicationChange(
    query,
    operation.source_topic_id,
    operation.destination_topic_id,
  )
  return true
}

async function finalizeTopicMergeProjection(
  query: TransactionQuery,
  operation: TopicMergeOperationRow,
): Promise<void> {
  await writeTopicMergeVoteProjection(query, operation)
  const { rows } = await query<{ template_key: string | null }>(
    `/* readSelectedTopicMergeExperienceTemplate */ SELECT template_key
      FROM topic_merge_experience_templates WHERE operation_id = $1::uuid`,
    [operation.id],
  )
  const selection = rows[0]
  if (selection) {
    await setTopicExperienceFacet(operation.destination_topic_id, selection.template_key, { query })
  }
  await writeTopicMergeRatingsAndSource(query, operation)
}

async function writeTopicMergeVoteProjection(
  query: TransactionQuery,
  operation: TopicMergeOperationRow,
): Promise<void> {
  const stats = operation.metric_stats
  const { metric_snapshot_xmax: xmax, metric_snapshot_xip_count: xipCount } = operation
  if (xmax === null || xipCount === null)
    throw new Error('Topic merge vote metric snapshot was not captured')
  // no-mistakes-disable-next-line postgres-required-predicates: an admitted merge finishes even when its destination was deleted while it ran.
  await query(
    `/* finalizeTopicMergeDomain destination aliases */ UPDATE topics SET
    aliases=(SELECT (jsonb_populate_record(NULL::topics,
      jsonb_build_object('aliases', destination_aliases_after))).aliases
      FROM topic_merge_operations WHERE id=$2::uuid)
    WHERE id=$1::uuid`,
    [operation.destination_topic_id, operation.id],
  )
  await query(
    buildElectionStatsUpdateQuery(TOPIC_ELECTION_CONFIG, operation.destination_topic_id, {
      votes_score_up: stats.votes_score_up,
      votes_score_none: stats.votes_score_none,
      votes_score_down: stats.votes_score_down,
      votes_count_up: stats.votes_count_up,
      votes_count_none: stats.votes_count_none,
      votes_count_down: stats.votes_count_down,
      snapshot: { xmax, xipCount },
    }),
  )
}

async function writeTopicMergeRatingsAndSource(
  query: TransactionQuery,
  operation: TopicMergeOperationRow,
): Promise<void> {
  const stats = operation.metric_stats
  await query(
    `/* finalizeTopicMergeDomain metrics */ INSERT INTO topic_metrics(topic_id,ratings__revision,ratings__score__1, ratings__score__2, ratings__score__3, ratings__score__4, ratings__score__5, ratings__count__1, ratings__count__2, ratings__count__3, ratings__count__4, ratings__count__5, bookmarks__follow_count)
    VALUES($1::uuid,1,$2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
    ON CONFLICT(topic_id) DO UPDATE SET ratings__score__1=EXCLUDED.ratings__score__1, ratings__score__2=EXCLUDED.ratings__score__2, ratings__score__3=EXCLUDED.ratings__score__3, ratings__score__4=EXCLUDED.ratings__score__4, ratings__score__5=EXCLUDED.ratings__score__5, ratings__count__1=EXCLUDED.ratings__count__1, ratings__count__2=EXCLUDED.ratings__count__2, ratings__count__3=EXCLUDED.ratings__count__3, ratings__count__4=EXCLUDED.ratings__count__4, ratings__count__5=EXCLUDED.ratings__count__5, bookmarks__follow_count=EXCLUDED.bookmarks__follow_count,
      ratings__updated_at=CURRENT_TIMESTAMP,ratings__revision=topic_metrics.ratings__revision+1`,
    [
      operation.destination_topic_id,
      stats.ratings__score__1,
      stats.ratings__score__2,
      stats.ratings__score__3,
      stats.ratings__score__4,
      stats.ratings__score__5,
      stats.ratings__count__1,
      stats.ratings__count__2,
      stats.ratings__count__3,
      stats.ratings__count__4,
      stats.ratings__count__5,
      stats.bookmarks__follow_count,
    ],
  )
  await finalizeTopicMergeSource(query, operation)
}

async function finalizeTopicMergeSource(
  query: TransactionQuery,
  operation: TopicMergeOperationRow,
) {
  await query(
    `/* finalizeTopicMergeDomain source */ UPDATE topics SET merged_into_topic_id=$2::uuid,
    merged_at=CURRENT_TIMESTAMP,merged_by_id=$3::uuid,
    updated_by_id=(SELECT id FROM users WHERE id=$3::uuid AND deleted_at IS NULL),
    aliases='{}'::text[] WHERE id=$1::uuid`,
    [operation.source_topic_id, operation.destination_topic_id, operation.requested_by_id],
  )
  await query(
    `/* finalizeTopicMergeDomain source metrics */ DELETE FROM topic_metrics WHERE topic_id=$1::uuid`,
    [operation.source_topic_id],
  )
}
