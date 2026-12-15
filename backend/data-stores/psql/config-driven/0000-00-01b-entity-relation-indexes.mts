import {
  entityRelationMetadatum,
  type EntityRelationMetadata,
} from '@voucha/types/entities/entity-relations-metadata'
import { getElectionIndexName } from './utils/election-sql-identifiers.mts'
import { buildConstraintAddAndValidateSql } from '@vouchington/postgres/catalog-guarded-ddl'

const ACTIVE_SUBJECT_BEST_INDEX_COLUMNS =
  'subject_id, votes_score_sort DESC, created_at DESC, object_id DESC'
const ACTIVE_SUBJECT_NEWEST_INDEX_COLUMNS = 'subject_id, created_at DESC, object_id DESC'

/**
 * Creates indexes and triggers for entity relation tables.
 *
 * This runs AFTER tables and partitions are created (in 0000-00-00-entity-relations.mts)
 * to avoid "column does not exist" errors when creating indexes on partitioned tables.
 *
 * PostgreSQL requires all partitions to exist before creating indexes on partitioned tables,
 * because it propagates the index definition to all partitions.
 *
 * loaded by path by the config-driven migration runner
 */
export default function generateEntityRelationIndexesSql(): string {
  return entityRelationMetadatum.map(createEntityRelationIndexes).join('\n\n')
}

function createEntityRelationIndexes(metadata: EntityRelationMetadata): string {
  let query = ''

  const subjectColumns = 'subject_id'
  const objectColumns = 'object_id'

  // Create vote sort indexes for election-capable tables
  // Note: UNIQUE INDEX on id alone is not valid for partitioned tables (partition key must be included).
  // UUIDv7 id values are probabilistically unique without an enforced constraint.
  if (metadata.election) {
    query += `
CREATE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, 'id')}
ON "${metadata.table_name}" (id);

CREATE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, 'votes_score_sort__id')}
ON "${metadata.table_name}" (votes_score_sort DESC, id);

CREATE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, 'positive_score__id')}
ON "${metadata.table_name}" (votes_score_sort DESC, id)
WHERE votes_score_net > 0;

CREATE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, 'subject__best')}
ON "${metadata.table_name}" (${ACTIVE_SUBJECT_BEST_INDEX_COLUMNS})
WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, 'trending_topics')}
ON "${metadata.table_name}" (id, object_id)
WHERE deleted_at IS NULL AND votes_score_net > 0;
`
  }

  query += `
CREATE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, 'subject__newest')}
ON "${metadata.table_name}" (${ACTIVE_SUBJECT_NEWEST_INDEX_COLUMNS})
WHERE deleted_at IS NULL;
`

  if (metadata.object_type === 'experience_series') {
    query += `
CREATE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, 'management_page')}
ON "${metadata.table_name}" (subject_id, created_at DESC, management_key DESC)
WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, 'management_key')}
ON "${metadata.table_name}" (subject_id, management_key)
WHERE deleted_at IS NULL;
`
  }

  // Create reverse lookup index (for all tables)
  query += `
CREATE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, 'reverse_index')}
ON "${metadata.table_name}" (${objectColumns}, ${subjectColumns});
`

  // Purging a user fires `ON DELETE SET NULL` on both actor columns; each cascade probes these
  // sparse indexes instead of sequentially scanning the relation table.
  for (const column of ['created_by_id', 'deleted_by_id']) {
    query += `
CREATE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, column)}
ON "${metadata.table_name}" (${column})
WHERE ${column} IS NOT NULL;
`
  }

  if (metadata.object_type === 'url') {
    query += `
CREATE INDEX IF NOT EXISTS ${getElectionIndexName(metadata.table_name, 'active_reverse')}
ON "${metadata.table_name}" (${objectColumns}, ${subjectColumns})
WHERE deleted_at IS NULL;
`
  }

  // Emit any extra indexes defined on the relation config
  for (const extraIndex of metadata.extra_indexes) {
    query += `\n${extraIndex}\n`
  }

  if (metadata.table_name === 'relation__post__related__url') {
    query += `
CREATE INDEX IF NOT EXISTS idx_relation__post__related__url__subject__best_positive
ON relation__post__related__url (subject_id, votes_score_sort DESC, created_at DESC, object_id DESC)
WHERE deleted_at IS NULL AND votes_score_net > 0;

CREATE INDEX IF NOT EXISTS idx_relation__post__related__url__subject__recovery
ON relation__post__related__url (subject_id, id) INCLUDE (object_id)
WHERE deleted_at IS NULL AND votes_score_net > 0;

CREATE INDEX IF NOT EXISTS idx_relation__post__related__url__subject__projection_source
ON relation__post__related__url (subject_id, created_by_id, object_id)
WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_relation__post__related__url__positive_reverse
ON relation__post__related__url (object_id, subject_id)
WHERE deleted_at IS NULL AND votes_score_net > 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'relation__post__related__url'::regclass
      AND tgname = 'trigger_story_post_related_url_projection_relation_mutation'
  ) THEN
    CREATE TRIGGER trigger_story_post_related_url_projection_relation_mutation
    AFTER INSERT OR UPDATE OF deleted_at, created_at
    ON relation__post__related__url
    FOR EACH ROW EXECUTE FUNCTION fn_project_story_post_related_url_relation_mutation();
  END IF;
END $$;
`
    // The mutation fence table is created by an earlier SQL migration, before this relation table.
    query += `\n${buildConstraintAddAndValidateSql(
      'story_post_related_url_projection_relation_mutations',
      'story_post_url_projection_mutations_relation_fkey',
      'FOREIGN KEY (post_id, relation_id) REFERENCES relation__post__related__url (subject_id, id) ON DELETE CASCADE',
      'relation__post__related__url',
    ).join('\n')}\n`
  }

  if (metadata.table_name === 'relation__remote_actor__follow__user') {
    const relation = metadata.table_name
    const constraint = 'fk_remote_follow__inbound_follow_activity_row_id'
    // The retained Follow identity keeps its actor and user FKs in the fixed migration.
    // Terminal identity expiration clears only the optional cycle pointer; actor and target facts remain.
    const definition =
      'FOREIGN KEY (subject_id, object_id, inbound_follow_activity_row_id) REFERENCES activitypub_remote_follow_activities(remote_actor_identity_id, target_user_id, id) ON DELETE SET NULL (inbound_follow_activity_row_id) DEFERRABLE INITIALLY DEFERRED'
    query += `\n${buildConstraintAddAndValidateSql(
      relation,
      constraint,
      definition,
      'activitypub_remote_follow_activities',
    ).join('\n')}\n`
    query += `
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = '${relation}'::regclass
      AND conname = '${constraint}'
      AND convalidated
      AND pg_get_constraintdef(oid, true) =
        'FOREIGN KEY (subject_id, object_id, inbound_follow_activity_row_id) REFERENCES activitypub_remote_follow_activities(remote_actor_identity_id, target_user_id, id) ON DELETE SET NULL (inbound_follow_activity_row_id) DEFERRABLE INITIALLY DEFERRED'
  ) THEN
    RAISE EXCEPTION 'Remote Follow activity FK is missing, unvalidated, or has an unexpected definition';
  END IF;
END $$;
COMMENT ON COLUMN ${relation}.inbound_follow_activity_row_id IS 'Current inbound Follow activity cycle; expiring a terminal identity clears this optional pointer and never authorizes the relation.';
`
  }

  if (metadata.table_name === 'relation__user__follow__user')
    query += `\nCREATE INDEX IF NOT EXISTS idx_relation__user__follow__user__reporting_created_at
  ON relation__user__follow__user(created_at, subject_id, object_id);
COMMENT ON INDEX idx_relation__user__follow__user__reporting_created_at IS 'Ordered source-day initialization and bounded follow-day reporting/reconciliation walks.';
`
  return query.trim()
}
