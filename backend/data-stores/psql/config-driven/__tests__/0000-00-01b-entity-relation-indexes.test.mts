import { describe, expect, it } from 'vitest'
import { parsePostgresSql } from 'no-mistakes'
import { entityRelationMetadatum } from '@voucha/types/entities/entity-relations-metadata'
import idempotent from '../0000-00-01b-entity-relation-indexes.mts'

async function findIndexShapeCollisions(sql: string): Promise<string[]> {
  const facts = await parsePostgresSql({ sql })
  if (facts.diagnostics.length > 0) throw new Error(facts.diagnostics[0].message)
  const byShapeKey = new Map<string, { table: string; names: Set<string> }>()
  for (const statement of facts.statements) {
    if (statement.kind !== 'createIndex') continue
    const { index } = statement
    const idxname = index.name?.parts.at(-1)?.value
    if (!idxname) continue
    const table = index.table.parts.at(-1)!.value
    const shapeKey = index.structuralIdentity
    const entry = byShapeKey.get(shapeKey) ?? { table, names: new Set<string>() }
    entry.names.add(idxname)
    byShapeKey.set(shapeKey, entry)
  }
  return [...byShapeKey.values()]
    .filter(({ names }) => names.size > 1)
    .map(({ table, names }) => `${table}: ${[...names].toSorted().join(' vs ')}`)
}

describe('0000-00-01b-entity-relation-indexes', () => {
  it('should generate valid SQL for entity relation indexes', () => {
    const sql = idempotent()

    expect(sql.includes('idx_') || sql.trim() === '').toBe(true)
  })

  it('generates active subject-scoped best and newest indexes for election relations', () => {
    const sql = idempotent()

    expect(sql).toContain('idx_relation__post__category__topic__subject__best')
    expect(sql).toContain(
      'ON "relation__post__category__topic" (subject_id, votes_score_sort DESC, created_at DESC, object_id DESC)',
    )
    expect(sql).toContain('idx_relation__post__category__topic__subject__newest')
    expect(sql).toContain(
      'ON "relation__post__category__topic" (subject_id, created_at DESC, object_id DESC)',
    )
    expect(sql).toContain('WHERE deleted_at IS NULL;')
    expect(sql).not.toContain('idx_relation__user__follow__post__subject__best')
    expect(sql).toContain('idx_relation__user__follow__post__subject__newest')
    expect(sql).not.toContain('idx_relation__user__follow__post__subject__page')
    expect(sql).toContain(
      'ON "relation__user__follow__post" (subject_id, created_at DESC, object_id DESC)',
    )
  })

  it('keeps topic-side positive candidate lookups selective', () => {
    const sql = idempotent()

    expect(sql).toContain(
      'ON relation__post__category__topic ((CASE WHEN deleted_at IS NULL AND votes_score_net > 0 THEN object_id END), subject_id)\nWHERE deleted_at IS NULL AND votes_score_net > 0;',
    )
    expect(sql).toContain(
      'ON relation__post__category__topic_alias ((CASE WHEN deleted_at IS NULL AND votes_score_net > 0 THEN object_id END), subject_id)\nWHERE deleted_at IS NULL AND votes_score_net > 0;',
    )
    expect(sql).toContain('ON "relation__post__category__topic" (object_id, subject_id);')
    expect(sql).toContain('ON "relation__post__category__topic_alias" (object_id, subject_id);')
  })

  it('reuses composite newest indexes for all private user post collections', () => {
    const generatedSql = idempotent()
    for (const predicate of ['save', 'hide', 'follow', 'subscribe']) {
      expect(generatedSql).toContain(`idx_relation__user__${predicate}__post__subject__newest`)
      expect(generatedSql).toContain(
        `ON "relation__user__${predicate}__post" (subject_id, created_at DESC, object_id DESC)`,
      )
      expect(generatedSql).not.toContain(`idx_relation__user__${predicate}__post__subject__page`)
    }
  })

  it('indexes both actor FK columns of every relation table for user-purge SET NULL cascades', () => {
    const sql = idempotent()

    for (const { table_name } of entityRelationMetadatum) {
      for (const column of ['created_by_id', 'deleted_by_id']) {
        expect(sql).toContain(`ON "${table_name}" (${column})\nWHERE ${column} IS NOT NULL;`)
      }
    }
  })

  it('generates the active reverse index for remote follower keyset pages', () => {
    const sql = idempotent()

    expect(sql).toContain('idx_relation__remote_actor__follow__user__active_reverse')
    expect(sql).toContain(
      'ON relation__remote_actor__follow__user (object_id, subject_id)\nWHERE deleted_at IS NULL;',
    )
  })

  it('keeps RSS follow time-window counts from skip-scanning one feed', () => {
    const sql = idempotent()

    // object_id stays in the index for the trending aggregate's index-only scan, but not as a
    // key. A (created_at, object_id) key lets PostgreSQL 18 skip-scan object equality and then
    // read every follower before LIMIT.
    expect(sql).toContain(
      'CREATE INDEX IF NOT EXISTS idx_relation__user__follow__rss_feed__created_at\nON relation__user__follow__rss_feed (created_at) INCLUDE (object_id)\nWHERE deleted_at IS NULL;',
    )
    expect(sql).not.toContain(
      'ON relation__user__follow__rss_feed (created_at, object_id)\nWHERE deleted_at IS NULL;',
    )
  })

  it('generates active reverse indexes for bounded URL relation cleanup pages', () => {
    const sql = idempotent()

    expect(sql).toContain('idx_relation__post__related__url__subject__projection_source')
    expect(sql).toContain(
      'ON relation__post__related__url (subject_id, created_by_id, object_id)\nWHERE deleted_at IS NULL;',
    )
    expect(sql).toContain('idx_relation__post__related__url__active_reverse')
    expect(sql).toContain(
      'ON "relation__post__related__url" (object_id, subject_id)\nWHERE deleted_at IS NULL;',
    )
  })

  it('attaches the story projection mutation fence after relation tables exist', () => {
    const sql = idempotent()

    expect(sql).toContain(
      "tgrelid = 'relation__post__related__url'::regclass\n      AND tgname = 'trigger_story_post_related_url_projection_relation_mutation'",
    )
    expect(sql).toContain(
      'CREATE TRIGGER trigger_story_post_related_url_projection_relation_mutation',
    )
    expect(
      sql.match(/CREATE TRIGGER trigger_story_post_related_url_projection_relation_mutation/g),
    ).toHaveLength(1)
  })

  it('adds the mutation fence foreign key once, after the relation table exists', () => {
    const sql = idempotent()
    const constraint = 'story_post_url_projection_mutations_relation_fkey'

    expect(sql).toContain(
      'FOREIGN KEY (post_id, relation_id) REFERENCES relation__post__related__url (subject_id, id) ON DELETE CASCADE NOT VALID',
    )
    expect(sql).toContain(`VALIDATE CONSTRAINT ${constraint}`)
    expect(sql.match(new RegExp(`ADD CONSTRAINT ${constraint}`, 'g'))).toHaveLength(1)
  })

  it('guards the remote Follow cycle against its retained actor identity', () => {
    const sql = idempotent()
    const constraint = 'fk_remote_follow__inbound_follow_activity_row_id'
    const definition =
      'FOREIGN KEY (subject_id, object_id, inbound_follow_activity_row_id) REFERENCES activitypub_remote_follow_activities(remote_actor_identity_id, target_user_id, id) ON DELETE SET NULL (inbound_follow_activity_row_id) DEFERRABLE INITIALLY DEFERRED'

    expect(sql).toContain(definition)
    expect(sql).toContain(`VALIDATE CONSTRAINT ${constraint}`)
    expect(sql).toContain(
      'Remote Follow activity FK is missing, unvalidated, or has an unexpected definition',
    )
    expect(sql.match(new RegExp(`ADD CONSTRAINT ${constraint}`, 'g'))).toHaveLength(1)
    expect(sql).not.toContain('activitypub_remote_follow_activities_remote_actor_id_fkey')
  })

  it('has no differently-named indexes with an identical definition shape', async () => {
    const collisions = await findIndexShapeCollisions(idempotent())

    expect(collisions).toEqual([])
  })

  it('rejects a previous and current index with an equivalent shape but different names', async () => {
    // A renamed duplicate in current generator output must fail structurally.
    // ast-grep-ignore: no-sql-in-backend-tests -- fixture for the duplicate index check
    const sql = `
      CREATE INDEX IF NOT EXISTS idx_relation__post__category__topic__subject__best_old ON "relation__post__category__topic" (subject_id) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_relation__post__category__topic__subject__best ON "relation__post__category__topic" (subject_id) WHERE deleted_at IS NULL;
    `

    const collisions = await findIndexShapeCollisions(sql)

    expect(collisions).toEqual([
      'relation__post__category__topic: idx_relation__post__category__topic__subject__best vs idx_relation__post__category__topic__subject__best_old',
    ])
  })
})
