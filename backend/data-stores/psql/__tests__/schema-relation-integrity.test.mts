import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { onGracefulShutdown } from '../index.mts'
import { createLocalTestUser } from '../../../test-helpers/data-stores/psql/users.mts'
import {
  getAdminImportRelationCatalog,
  getEntityRelationTargetForeignKeys,
  getMismatchedAdminImportTargetViolationCodes,
} from '../../../test-helpers/data-stores/psql/relation-integrity.mts'
import {
  entityRelationMetadatum,
  getEntityRelationVoteTableName,
} from '@voucha/types/entities/entity-relations-metadata'

describe('PostgreSQL relation schema integrity', () => {
  afterAll(async () => {
    await onGracefulShutdown()
  })

  it('uses concrete foreign keys for admin import results', async () => {
    const { foreignKeys: rows, invariants } = await getAdminImportRelationCatalog()

    expect(rows.map(row => `${row.column_name}:${row.target_table}:${row.delete_rule}`)).toEqual([
      'rss_feed_id:rss_feeds:RESTRICT',
      'topic_id:topics:RESTRICT',
    ])

    expect(invariants).toHaveLength(1)
    expect(invariants[0]!.constraint_definition).toContain('completed_at IS NOT NULL')
    expect(invariants[0]!.constraint_definition).toContain(
      'num_nonnulls(topic_id, rss_feed_id) = 1',
    )
    expect(invariants[0]!.target_trigger_count).toBe(1)
  })

  it('rejects completed admin import targets that do not match the batch type', async () => {
    const user = await createLocalTestUser()
    await expect(
      getMismatchedAdminImportTargetViolationCodes(user.id, randomUUID()),
    ).resolves.toEqual(['23514', '23514', '23514'])
  })

  it('uses concrete composite foreign keys for relation votes', async () => {
    const electionRelations = entityRelationMetadatum.filter(metadata => metadata.election)
    const relationTables = electionRelations.map(metadata => metadata.table_name)
    const voteTables = electionRelations.map(getEntityRelationVoteTableName)
    const rows = await getEntityRelationTargetForeignKeys(relationTables, voteTables)

    for (const metadata of electionRelations) {
      const targetRows = rows.filter(row => row.target_table === metadata.table_name)
      expect(targetRows.map(row => row.source_table).toSorted()).toEqual([
        getEntityRelationVoteTableName(metadata),
      ])
      for (const row of targetRows) {
        expect(row.definition).toContain('FOREIGN KEY (')
        expect(row.definition).toContain('subject_id')
        expect(row.definition).toContain('ON DELETE CASCADE')
      }
    }
  })
})
