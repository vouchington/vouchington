import type { TopicMergeBookmarkTableName } from './merge-bookmark-writes.mts'
import {
  assertWhitelistedSqlIdentifier,
  registerPostCommitAction,
  type TransactionQuery,
} from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import { topicMergeReferencePageColumns as columns } from './merge-reference-page-inventory.mts'
import {
  processTopicMergeBookmarkReferencePage,
  processTopicMergeClaimReferencePage,
} from './merge-reference-conflict-pages.mts'
import type { MergeReferenceTable } from './merge-reference-sql.mts'
import { processTopicMergeVoteReferencePage } from './merge-topic-votes-page.mts'
import { processTopicMergePostTopicProofPage } from './merge-post-topic-proof-page.mts'

function isBookmarkReference(
  reference: MergeReferenceTable,
): reference is MergeReferenceTable<TopicMergeBookmarkTableName> {
  return reference.table.startsWith('relation__')
}

/** A finite inventory selects one index-served source column and one bounded write page. */
export async function processTopicMergeReferencePage(
  query: TransactionQuery,
  operationId: string,
  reference: MergeReferenceTable,
  sourceId: string,
  destinationId: string,
  limit: number,
): Promise<number> {
  const { table } = reference
  if (table === 'post_review_topic_ratings' || table === 'post_experience_topics') {
    return processTopicMergePostTopicProofPage(query, table, sourceId, destinationId, limit)
  }
  const sourceColumns = reference.columns.map(column =>
    assertWhitelistedSqlIdentifier(column, columns, 'topicMergePageColumn'),
  )
  const source = sourceColumns.map(column => `s.${column} = $1::uuid`).join(' OR ')
  const map = (column: string) =>
    sourceColumns.includes(column)
      ? `CASE WHEN s.${column} = $1::uuid THEN $2::uuid ELSE s.${column} END`
      : `s.${column}`
  const assignments = sourceColumns.map(column => `${column} = ${map(column)}`).join(', ')
  const collision = reference.collisionKey
    ?.map(column => {
      const identifier = assertWhitelistedSqlIdentifier(
        column,
        columns,
        'topicMergeCollisionColumn',
      )
      return `d.${identifier} IS NOT DISTINCT FROM ${map(identifier)}`
    })
    .join(' AND ')
  const live = reference.live
    ? `AND ${reference.live.replaceAll(/\b([a-z_]+_at)\b/g, 'd.$1')} AND ${reference.live.replaceAll(/\b([a-z_]+_at)\b/g, 's.$1')}`
    : ''
  const collides = collision
    ? `EXISTS (SELECT 1 FROM ${table} d WHERE ${collision} AND (d.tableoid,d.ctid) <> (s.tableoid,s.ctid) ${live})`
    : 'FALSE'
  // Claims have retained moderation references. Drain the one losing claim's SET NULL fan-out
  // before deleting that parent; the source row stays selectable until its children are empty.
  if (reference.preferVerified)
    return processTopicMergeClaimReferencePage(query, sourceId, destinationId, limit)
  if (reference.table === 'topic_votes')
    return processTopicMergeVoteReferencePage(query, operationId, sourceId, destinationId, limit)
  if (isBookmarkReference(reference))
    return processTopicMergeBookmarkReferencePage(query, reference, sourceId, destinationId)
  // A dropped duplicate list row lowers that community's item count, so name it for eviction.
  const removedCommunity = table === 'community_list_topics' ? 's.community_id' : 'NULL::uuid'
  // A repointed hostname carries `topic_id` in its cache entry, so name it too.
  const movedHostname =
    table === 'url_hostnames'
      ? `jsonb_build_object('id', s.id, 'hostname', s.hostname)`
      : 'NULL::jsonb'
  // Cached topic attributes are keyed by the row's owner, which a reference rewrite can differ from.
  const attributeOwner =
    table === 'card_topics' ||
    table === 'rewards_program_topics' ||
    table === 'rewards_program_status_topics'
      ? 's.topic_id'
      : table === 'retailer_countries'
        ? 's.retailer_topic_id'
        : table === 'referral_program_topic_link_validation_rule_sets'
          ? 's.referral_program_topic_id'
          : 'NULL::uuid'
  const { rows } = await query<{
    consumed: number
    attribute_owner_ids: string[] | null
    community_ids: string[] | null
    hostnames: Array<{ id: string; hostname: string }> | null
  }>(
    `/* processTopicMergeReferencePage */ WITH page AS MATERIALIZED (
      SELECT s.tableoid, s.ctid FROM ${table} s WHERE ${source} LIMIT $3
    ), removed AS (
      DELETE FROM ${table} s USING page WHERE s.tableoid = page.tableoid AND s.ctid = page.ctid AND ${collides} RETURNING ${removedCommunity} AS community_id, ${attributeOwner} AS owner_id
    ), moved AS (
      UPDATE ${table} s SET ${assignments} FROM page
      WHERE s.tableoid = page.tableoid AND s.ctid = page.ctid AND NOT ${collides} RETURNING ${movedHostname} AS hostname, ${attributeOwner} AS owner_id
    ) SELECT count(*)::integer AS consumed,
      (SELECT array_agg(community_id) FILTER (WHERE community_id IS NOT NULL) FROM removed) AS community_ids,
      (SELECT jsonb_agg(hostname) FILTER (WHERE hostname IS NOT NULL) FROM moved) AS hostnames,
      (SELECT array_agg(owner_id) FILTER (WHERE owner_id IS NOT NULL)
        FROM (SELECT owner_id FROM removed UNION SELECT owner_id FROM moved) owners) AS attribute_owner_ids
    FROM page`,
    [sourceId, destinationId, limit],
  )
  const {
    consumed,
    community_ids: communityIds,
    hostnames,
    attribute_owner_ids: ownerIds,
  } = rows[0]!
  if (ownerIds) {
    const topicIds = [...new Set([sourceId, ...ownerIds])]
    registerPostCommitAction(query, () => invalidate.topic_attributes(...topicIds))
  }
  if (communityIds)
    registerPostCommitAction(query, () => invalidate.community_list_item_counts(...communityIds))
  if (hostnames) registerPostCommitAction(query, () => invalidate.url_hostnames(...hostnames))
  return consumed
}
