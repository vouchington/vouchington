import { PUBLISHER_TYPE_SLUGS } from '@ts-shared/utils/publisher-types'
import type { BasicUser } from '@voucha/types/entities/user'
import type { EntityRelationMetadata } from './metadata.mts'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { EntityIdentifier, UpsertEntityTypes } from './upsert-helpers.mts'
import type { UpsertEntityRelationsOptions } from './upsert-helpers-types.mts'

const BASE_RELATION_RETURNING_COLUMNS = [
  'subject_id',
  'object_id',
  'created_by_id',
  'created_at',
  'deleted_at',
  'deleted_by_id',
] as const

type RelationReturningColumn =
  | (typeof BASE_RELATION_RETURNING_COLUMNS)[number]
  | 'id'
  | 'outbound_activitypub_follow_activity_id'

function buildRelationColumns(relation: EntityRelationMetadata): {
  columns: string[]
  primaryKeyColumns: string[]
  returningColumns: RelationReturningColumn[]
} {
  const primaryKeyColumns: string[] = ['subject_id', 'object_id']
  const columns: string[] = [...primaryKeyColumns, 'created_by_id']
  const returningColumns: RelationReturningColumn[] = [...BASE_RELATION_RETURNING_COLUMNS]
  if (relation.election) {
    returningColumns.push('id')
  }
  if (isUserFollowRelation(relation)) {
    columns.push('outbound_activitypub_follow_activity_id')
    returningColumns.push('outbound_activitypub_follow_activity_id')
  }

  return { columns, primaryKeyColumns, returningColumns }
}

export function buildInsertQuery(
  relation: EntityRelationMetadata,
  // null only for remote-origin writes (e.g. an inbound ActivityPub Follow) — created_by_id is a
  // nullable FK (`ON DELETE SET NULL`) for exactly this reason.
  creator: BasicUser | null,
  pairs: Array<{
    subject: UpsertEntityTypes | EntityIdentifier
    object: UpsertEntityTypes | EntityIdentifier
  }>,
  options?: UpsertEntityRelationsOptions,
): SQLStatement {
  return sql`/* buildInsertQuery */`.append(buildInsertBody(relation, creator, pairs, options))
}

export function buildInsertBody(
  relation: EntityRelationMetadata,
  creator: BasicUser | null,
  pairs: Array<{
    subject: UpsertEntityTypes | EntityIdentifier
    object: UpsertEntityTypes | EntityIdentifier
  }>,
  options?: UpsertEntityRelationsOptions,
): SQLStatement {
  if (pairs.length === 0) throw new Error('buildInsertQuery requires at least one pair')
  const { columns, primaryKeyColumns, returningColumns } = buildRelationColumns(relation)
  const subjectIds = pairs.map(({ subject }) => subject.id)
  const objectIds = pairs.map(({ object }) => object.id)
  const table = relation.table_name

  // OLD is the version ON CONFLICT actually replaced, including a concurrent soft deletion.
  const query = sql`
    WITH input AS (
      SELECT subject_id, object_id, ordinality
      FROM unnest(${subjectIds}::uuid[], ${objectIds}::uuid[]) WITH ORDINALITY
        AS t(subject_id, object_id, ordinality)
    ),
    upserted AS (
      INSERT INTO `
  query.append(table)
  query.append(sql` (`)
  query.append(columns.join(', '))
  query.append(sql`)
      SELECT input.subject_id, input.object_id, ${creator?.id ?? null}`)
  if (isUserFollowRelation(relation)) {
    query.append(sql`, uuidv7()`)
  }
  query.append(sql`
      FROM input`)
  if (relation.predicate === 'publisher_type') {
    query.append(sql`
      JOIN topics source ON source.id = input.subject_id
        AND source.topic_type = 'rss_feed'
        AND source.deleted_at IS NULL AND source.merged_into_topic_id IS NULL
      JOIN topics publisher ON publisher.id = input.object_id
        AND publisher.slug = ANY(${PUBLISHER_TYPE_SLUGS})
        AND publisher.deleted_at IS NULL AND publisher.merged_into_topic_id IS NULL`)
  }
  // A bookmark never lands on a topic soft-deleted since the caller looked it up, so the caller
  // needs no second read of the topic. The row is simply not inserted and not returned.
  if (relation.is_bookmark && relation.object_type === 'topic') {
    query.append(sql`
      JOIN topics live_topic ON live_topic.id = input.object_id AND live_topic.deleted_at IS NULL`)
  }
  query.append(sql`
      ORDER BY input.subject_id, input.object_id
      ON CONFLICT (`)
  query.append(primaryKeyColumns.join(', '))
  query.append(sql`)
	        DO UPDATE SET
	          created_at = CASE
	            WHEN `)
  query.append(table)
  query.append(sql`.deleted_at IS NULL THEN `)
  query.append(table)
  query.append(sql`.created_at
	            ELSE clock_timestamp()
	          END,
	          deleted_at = NULL,
	          deleted_by_id = NULL`)
  if (isUserFollowRelation(relation)) {
    query.append(sql`,
            outbound_activitypub_distributed_activity_id = CASE
              WHEN `)
    query.append(table)
    query.append(sql`.deleted_at IS NULL THEN `)
    query.append(table)
    query.append(sql`.outbound_activitypub_distributed_activity_id
              ELSE NULL
            END,
            outbound_activitypub_follow_activity_id = CASE
              WHEN `)
    query.append(table)
    query.append(sql`.deleted_at IS NULL
                THEN `)
    query.append(table)
    query.append(sql`.outbound_activitypub_follow_activity_id
              ELSE uuidv7()
            END`)
  }
  if (options?.skipIfDeleted) {
    query.append(sql`
	          WHERE `)
    query.append(table)
    query.append(sql`.deleted_at IS NULL`)
  }
  query.append(sql`
	      RETURNING `)
  query.append(returningColumns.join(', '))
  query.append(sql`, (OLD.subject_id IS NULL OR OLD.deleted_at IS NOT NULL) AS newly_active
	    )
    SELECT `)
  query.append(returningColumns.map(column => `upserted.${column}`).join(', '))
  query.append(sql`, upserted.newly_active
    FROM upserted
    JOIN input
      ON input.subject_id = upserted.subject_id AND input.object_id = upserted.object_id
    ORDER BY input.ordinality
	  `)

  return query
}

function isUserFollowRelation(relation: EntityRelationMetadata): boolean {
  return (
    relation.subject_type === 'user' &&
    relation.predicate === 'follow' &&
    relation.object_type === 'user'
  )
}
