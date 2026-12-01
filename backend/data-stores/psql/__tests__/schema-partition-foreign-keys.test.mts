import assert from 'node:assert/strict'
import { afterAll, describe, expect, it } from 'vitest'
import { onGracefulShutdown } from '../index.mts'
import { PARTITION_DROP_POLICIES } from '../config-driven/utils/partition-drop-policies.mts'
import {
  registeredPartitionForeignKeys,
  retainedPartitionForeignKeys,
  unregisteredPartitionForeignKeys,
} from '../../../test-helpers/data-stores/psql/schema-partition-foreign-key-exceptions.mts'
import {
  getDirectPartitionChildForeignKeyRows,
  getNonPartitionedToPartitionedForeignKeys,
} from '../../../test-helpers/data-stores/psql/schema-partition-foreign-keys.mts'

describe('partition foreign keys', () => {
  afterAll(onGracefulShutdown)

  it('has no top-level foreign keys that reference physical partition children', async () => {
    const rows = await getDirectPartitionChildForeignKeyRows()

    expect(
      rows.map(
        row =>
          `${row.owner_table_name}.${row.constraint_name} -> ${row.target_child_table_name} (partition of ${row.target_parent_table_name})`,
      ),
    ).toEqual([])
  })

  it('registers foreign keys from ordinary tables with partition retirement', async () => {
    const rows = await getNonPartitionedToPartitionedForeignKeys()
    const registered: string[] = []
    const unregistered: string[] = []
    for (const { source_table, constraint_name, target_table } of rows) {
      const key = `${source_table}.${constraint_name} -> ${target_table}`
      const list = PARTITION_DROP_POLICIES[target_table]?.retirementReferenceTables?.includes(
        source_table,
      )
        ? registered
        : unregistered
      list.push(key)
    }

    assert.deepEqual(
      unregistered.toSorted(),
      [
        ...unregisteredPartitionForeignKeys,
        ...Object.keys(retainedPartitionForeignKeys),
      ].toSorted(),
      'Remove the foreign key or implement pointer cleanup and register the source table in the target’s retirementReferenceTables in partition-drop-policies.mts. Remove any resolved exception from schema-partition-foreign-key-exceptions.mts.',
    )
    for (const [key, reason] of Object.entries(retainedPartitionForeignKeys)) {
      assert.ok(reason.trim(), `Retained foreign key ${key} needs a reason.`)
      assert.ok(
        !unregisteredPartitionForeignKeys.includes(key),
        `List ${key} in one exception list, not both.`,
      )
    }
    assert.deepEqual(
      registered.toSorted(),
      registeredPartitionForeignKeys.toSorted(),
      'Remove the foreign key or verify cleanup for this exact constraint before listing it in registeredPartitionForeignKeys. Remove stale entries from schema-partition-foreign-key-exceptions.mts.',
    )
  })
})
