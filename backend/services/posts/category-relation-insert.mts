import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import type { PrivateUser } from '@services/users/types'
import { upsertEntityRelation } from '@services/entity-relations'
import type { EntityRelationMetadata } from '@services/entity-relations/metadata'
import { runRelationPublicationMutation } from '@services/entity-relations/publication-mutation'
import { recordPostTopicRelationPublicationChanges } from '@services/entity-relations/post-topic-publication'
import sql, { type SQLStatement } from 'sql-template-strings'

type InsertedCategoryRelation = {
  id: string
  subject_id: string
  object_id: string
  newly_active: boolean
  relation_kind: 'alias' | 'topic'
}

const relationWriteOptions = {
  vote: false as const,
  enqueueVoteStats: false,
  suppressNotificationReconcile: true,
}

/**
 * Alias and topic category rows are written once, before the muted-topic check. When both tables
 * change, one statement upserts aliases first, then topics, and both publication
 * captures stay on that statement's rows.
 */
export async function upsertPostCategoryRelationRows({
  aliasIds,
  aliasRelation,
  creator,
  options,
  postId,
  topicIds,
  topicRelation,
}: {
  aliasIds: string[]
  aliasRelation: EntityRelationMetadata
  creator: PrivateUser
  options: QueryOptions
  postId: string
  topicIds: string[]
  topicRelation: EntityRelationMetadata
}): Promise<{
  aliasRelations: Array<{ id: string }>
  topicRelations: Array<{ id: string; object_id: string }>
}> {
  const writeOptions = { ...options, ...relationWriteOptions }
  if (aliasIds.length === 0 && topicIds.length === 0) {
    return { aliasRelations: [], topicRelations: [] }
  }
  if (aliasIds.length === 0 || topicIds.length === 0) {
    const relation = aliasIds.length === 0 ? topicRelation : aliasRelation
    const ids = aliasIds.length === 0 ? topicIds : aliasIds
    const relations = await upsertEntityRelation(
      creator,
      relation,
      { id: postId },
      ids.map(id => ({ id })),
      writeOptions,
    )
    return aliasIds.length === 0
      ? {
          aliasRelations: [],
          topicRelations: relations.flatMap(row =>
            row.id ? [{ id: row.id, object_id: row.object_id }] : [],
          ),
        }
      : {
          aliasRelations: relations.flatMap(row => (row.id ? [{ id: row.id }] : [])),
          topicRelations: [],
        }
  }

  const statement = sql`/* buildInsertQuery */
    WITH `
  appendRelationUpsert(statement, 'alias', aliasRelation, creator.id, postId, aliasIds)
  statement.append(sql`, `)
  appendRelationUpsert(
    statement,
    'topic',
    topicRelation,
    creator.id,
    postId,
    topicIds,
    'alias_upserted',
  )
  statement.append(sql`
    SELECT alias_upserted.id, alias_upserted.subject_id, alias_upserted.object_id,
      alias_upserted.newly_active,
      'alias'::text AS relation_kind
    FROM alias_upserted
    UNION ALL
    SELECT topic_upserted.id, topic_upserted.subject_id, topic_upserted.object_id,
      topic_upserted.newly_active,
      'topic'::text AS relation_kind
    FROM topic_upserted
  `)

  let topicRelations: Array<{ id: string; object_id: string }> = []
  const aliasRelations = await runRelationPublicationMutation(
    writeOptions,
    aliasRelation.table_name,
    'activate',
    aliasIds,
    [],
    async (transactionQuery: TransactionQuery) => {
      const { rows } = await transactionQuery<InsertedCategoryRelation>(statement)
      const topics = rows.filter(row => row.relation_kind === 'topic')
      topicRelations = topics.map(row => ({ id: row.id, object_id: row.object_id }))
      await recordPostTopicRelationPublicationChanges(
        transactionQuery,
        topicRelation.table_name,
        topics.filter(row => row.newly_active),
      )
      return rows.filter(row => row.relation_kind === 'alias')
    },
  )
  return {
    aliasRelations: aliasRelations.map(row => ({ id: row.id })),
    topicRelations,
  }
}

function appendRelationUpsert(
  query: SQLStatement,
  prefix: 'alias' | 'topic',
  relation: EntityRelationMetadata,
  creatorId: string,
  postId: string,
  objectIds: string[],
  afterCte?: 'alias_upserted',
): void {
  const subjectIds = objectIds.map(() => postId)
  query.append(`${prefix}_input AS (
      SELECT subject_id, object_id, ordinality
      FROM unnest(`)
  query.append(sql`${subjectIds}::uuid[], ${objectIds}::uuid[]) WITH ORDINALITY
        AS t(subject_id, object_id, ordinality)
    ), `)
  query.append(`${prefix}_upserted AS (
      INSERT INTO `)
  query.append(relation.table_name)
  query.append(sql` (subject_id, object_id, created_by_id)
      SELECT input.subject_id, input.object_id, ${creatorId}
      FROM `)
  if (afterCte) query.append(`(SELECT count(*) FROM ${afterCte}) guard CROSS JOIN `)
  query.append(`${prefix}_input input
      ORDER BY input.subject_id, input.object_id
      ON CONFLICT (subject_id, object_id)
        DO UPDATE SET
          created_at = CASE
            WHEN `)
  query.append(relation.table_name)
  query.append(`.deleted_at IS NULL THEN `)
  query.append(relation.table_name)
  query.append(`.created_at
            ELSE clock_timestamp()
          END,
          deleted_at = NULL,
          deleted_by_id = NULL
      RETURNING id, subject_id, object_id, (old.id IS NULL OR old.deleted_at IS NOT NULL) AS newly_active
    )`)
}
