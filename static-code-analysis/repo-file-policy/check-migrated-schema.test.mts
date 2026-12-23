import { describe, expect, it } from 'vitest'
import { checkCompositeReferences } from './check-migrated-schema.mts'
import { partitionedSnapshotTable } from './schema-snapshot-test-fixtures.mts'

describe('checkCompositeReferences', () => {
  it('requires each composite UUID reference to have its own foreign key', () => {
    const table = partitionedSnapshotTable()
    const column = {
      dataType: 'uuid',
      nullable: false,
      ordinalPosition: 1,
      defaultExpression: null,
      generated: null,
      generatedExpression: null,
      identity: null,
      comment: null,
    }
    table.columns = { owner_id: column, processing_attempt_id: { ...column, ordinalPosition: 2 } }
    table.primaryKey = { columns: ['owner_id', 'processing_attempt_id'] }
    table.foreignKeys = {
      owner: {
        columns: ['owner_id'],
        referencedTable: 'owners',
        referencedColumns: ['id'],
        onDelete: 'CASCADE',
        onUpdate: 'NO ACTION',
        validated: true,
      },
    }
    expect(checkCompositeReferences({ links: table })).toEqual([
      '::error::links.processing_attempt_id needs a foreign key in the composite primary key',
    ])
    expect(checkCompositeReferences({ user_data_request_attempts: table })).toEqual([])
  })
})
