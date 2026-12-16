import { read } from '@data-stores/psql'
import { readPartitionSizes } from '@data-stores/psql/partition-sizes'
import onError from '@modules/on-error'
import { getClassifierRetentionDays } from '@services/data-retention/config'
import { PARTITION_DROP_POLICIES } from '@data-stores/psql/config-driven/utils/partition-drop-policies'
import { classifierRangeFromChild } from '@data-stores/psql/migration-runner/classifier-partition-range'
import {
  getMonthlyPartitionUpperBound,
  getPartitionDropAgeRefusal,
  type PartitionDropStatusReason,
} from '@data-stores/psql/migration-runner/partition-drop-guard'

export async function getPartitionStatus() {
  const referenceDate = new Date()
  try {
    const sizes = await readPartitionSizes(read)
    const tables = sizes.map(({ children, ...table }) => {
      const policy =
        table.split_operator === 'classifier'
          ? { minimumRetentionDays: getClassifierRetentionDays() }
          : PARTITION_DROP_POLICIES[table.name]
      const partitions = children.map(child => {
        const upperBound = table.split_operator
          ? (classifierRangeFromChild(table.name, child.name, child.bound)?.toDate ?? null)
          : getMonthlyPartitionUpperBound(table.name, child.name)
        // A catalog snapshot cannot prove completion. Cleanup checks live rows before detach.
        const drop_refusal: PartitionDropStatusReason | null =
          getPartitionDropAgeRefusal(
            { table: table.name, partition: child.name, upperBound },
            policy,
            referenceDate,
          ) ?? (table.split_operator || policy?.inFlightPredicates?.length ? 'check-pending' : null)
        return { ...child, drop_refusal }
      })
      return {
        ...table,
        partitions,
        partition_count: children.length,
        total_size_bytes: children.reduce((total, child) => total + child.size_bytes, 0),
      }
    })
    return { tables }
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    throw err
  }
}
