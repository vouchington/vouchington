import assert from 'node:assert/strict'
import { afterAll, describe, expect, it } from 'vitest'
import { onGracefulShutdown } from '../index.mts'
import { ALL_MONTHLY_PARTITION_TABLES } from '../config-driven/utils/partition-config.mts'
import {
  PARTITION_DROP_POLICIES,
  type PartitionDropPolicy,
} from '../config-driven/utils/partition-drop-policies.mts'
import { hasPreDetachReferenceDrain } from '../migration-runner/drain-monthly-partition-references.mts'
import { buildDrainStatements } from '../migration-runner/drain-monthly-partition-sql.mts'
import { retainedPartitionForeignKeys } from '../../../test-helpers/data-stores/psql/schema-partition-foreign-key-exceptions.mts'
import {
  getDirectPartitionChildForeignKeyRows,
  getInboundPartitionForeignKeys,
  getPartitionKeyDefinitions,
  getTablePrimaryKeyColumns,
} from '../../../test-helpers/data-stores/psql/schema-partition-foreign-keys.mts'

function retires(policy: PartitionDropPolicy | undefined): policy is PartitionDropPolicy {
  return (
    policy !== undefined &&
    (policy.minimumRetentionDays !== null || policy.preDetachReferenceCleanups !== undefined)
  )
}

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

  it('covers every inbound foreign key into a retiring partition parent', async () => {
    const policies = PARTITION_DROP_POLICIES
    const monthlyTables = new Set(ALL_MONTHLY_PARTITION_TABLES.map(config => config.table))
    const rows = await getInboundPartitionForeignKeys()
    for (const [key, reason] of Object.entries(retainedPartitionForeignKeys)) {
      assert.ok(reason.trim(), `Retained foreign key ${key} needs a reason.`)
    }

    const matchedDeclarations = new Set<string>()
    const uncovered: string[] = []
    const staleRetained = new Set(Object.keys(retainedPartitionForeignKeys))
    for (const row of rows) {
      const policy = policies[row.target_table]
      if (!retires(policy)) continue
      const key = `${row.source_table}.${row.constraint_name} -> ${row.target_table}`
      const parentKeyColumn = policy.partitionKeyColumn ?? 'id'
      const declaration = policy.preDetachReferenceCleanups?.find(cleanup => {
        if (cleanup.table !== row.source_table) return false
        const pairs =
          cleanup.action === 'set-null' ? [[cleanup.column, parentKeyColumn]] : cleanup.columns
        return (
          pairs.length === row.source_columns.length &&
          pairs.every(
            ([column, parentColumn], index) =>
              column === row.source_columns[index] && parentColumn === row.target_columns[index],
          )
        )
      })
      if (declaration) {
        matchedDeclarations.add(`${row.target_table}:${declaration.annotation}`)
        continue
      }
      if (row.source_is_partitioned && !monthlyTables.has(row.target_table)) continue
      if (!staleRetained.delete(key)) uncovered.push(key)
    }

    assert.deepEqual(
      uncovered.toSorted(),
      [],
      'Each foreign key above references a partition parent that retires. Declare how its reference is cleared before detach, record the lifecycle invariant that makes it safe, or remove the foreign key.',
    )
    assert.deepEqual(
      [...staleRetained],
      [],
      'Remove exceptions for constraints that disappeared, gained retirement coverage, or target a parent that no longer retires from schema-partition-foreign-key-exceptions.mts.',
    )
    const stale = Object.entries(policies).flatMap(([table, policy]) =>
      (policy.preDetachReferenceCleanups ?? [])
        .filter(cleanup => !matchedDeclarations.has(`${table}:${cleanup.annotation}`))
        .map(cleanup => `${table}: ${cleanup.annotation}`),
    )
    assert.deepEqual(
      stale,
      [],
      'Each preDetachReferenceCleanups declaration above matches no foreign key from that table into its parent. Fix the table or columns, or remove the declaration.',
    )
  })

  it('aligns pre-detach reference drain statements with policy keys and live table metadata', async () => {
    const drainPolicies = Object.entries(PARTITION_DROP_POLICIES).filter(
      (entry): entry is [string, PartitionDropPolicy] =>
        (entry[1].preDetachReferenceCleanups?.length ?? 0) > 0,
    )
    expect(drainPolicies.length).toBeGreaterThan(0)

    const parentTables = drainPolicies.map(([table]) => table)
    const refTables = [
      ...new Set(
        drainPolicies.flatMap(([, policy]) =>
          (policy.preDetachReferenceCleanups ?? []).map(cleanup => cleanup.table),
        ),
      ),
    ]
    const [pkMap, partKeyMap] = await Promise.all([
      getTablePrimaryKeyColumns(refTables),
      getPartitionKeyDefinitions(parentTables),
    ])

    for (const [table, policy] of drainPolicies) {
      expect(hasPreDetachReferenceDrain(table)).toBe(true)
      expect(policy.partitionKeyColumn).toBeDefined()
      expect(partKeyMap.get(table)).toBe(`RANGE (${policy.partitionKeyColumn})`)

      const cleanups = policy.preDetachReferenceCleanups ?? []
      for (const cleanup of cleanups) {
        const parentColumns =
          cleanup.action === 'set-null'
            ? [policy.partitionKeyColumn]
            : cleanup.columns.map(([, parentCol]) => parentCol)
        expect(parentColumns).toContain(policy.partitionKeyColumn)
        const actualPk = pkMap.get(cleanup.table) ?? []
        expect(actualPk).toEqual(cleanup.keyColumns ? [...cleanup.keyColumns] : [])
      }

      const statements = buildDrainStatements(table, `${table}__p_2026_01`)
      const annotations = statements.map(sql => /^\/\*\s*([^*]+?)\s*\*\//.exec(sql)?.[1])
      expect(annotations).toEqual(cleanups.map(cleanup => cleanup.drainAnnotation))
    }
  })
})
