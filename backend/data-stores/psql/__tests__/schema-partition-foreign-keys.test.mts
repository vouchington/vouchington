import assert from 'node:assert/strict'
import { afterAll, describe, expect, it } from 'vitest'
import { onGracefulShutdown } from '../index.mts'
import {
  MCP_CALL_AUDIT_RETENTION,
  type PartitionDropPolicy,
} from '../config-driven/utils/partition-drop-policies.mts'
import { resolvePartitionDropPolicies } from '../config-driven/utils/resolve-partition-drop-policies.mts'
import { retainedPartitionForeignKeys } from '../../../test-helpers/data-stores/psql/schema-partition-foreign-key-exceptions.mts'
import {
  getDirectPartitionChildForeignKeyRows,
  getNonPartitionedToPartitionedForeignKeys,
} from '../../../test-helpers/data-stores/psql/schema-partition-foreign-keys.mts'

function retires(policy: PartitionDropPolicy | undefined): policy is PartitionDropPolicy {
  return (
    policy !== undefined &&
    (policy.minimumRetentionDays !== null ||
      policy.minimumRetentionMonths !== undefined ||
      policy.minimumRetentionCalendarYears !== undefined ||
      policy.reviewDisputeHistory === true ||
      policy.retirementReferenceTables !== undefined ||
      policy.preDetachReferenceCleanups !== undefined)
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

  it('covers every foreign key from an ordinary table into a retiring partition parent', async () => {
    const policies = resolvePartitionDropPolicies({
      mcpCallAuditRetentionDays: MCP_CALL_AUDIT_RETENTION.default,
    })
    const rows = await getNonPartitionedToPartitionedForeignKeys()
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
      const declaration = policy.preDetachReferenceCleanups?.find(cleanup => {
        if (cleanup.table !== row.source_table) return false
        const pairs = cleanup.action === 'set-null' ? [[cleanup.column, 'id']] : cleanup.columns
        return (
          pairs.length === row.source_columns.length &&
          pairs.every(
            ([column, parentColumn], index) =>
              column === row.source_columns[index] && parentColumn === row.target_columns[index],
          )
        )
      })
      if (declaration) matchedDeclarations.add(`${row.target_table}:${declaration.annotation}`)
      if (declaration || policy.retirementReferenceTables?.includes(row.source_table)) continue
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
})
