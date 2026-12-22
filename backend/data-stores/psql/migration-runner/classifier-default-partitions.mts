import type { QueryExecutor } from '../types.mts'
import type { ClassifierResultTable } from '../config-driven/utils/partition-config.mts'

export async function createClassifierDefaultPartition(
  query: QueryExecutor,
  table: ClassifierResultTable,
): Promise<void> {
  await query(
    `/* createClassifierResultRange:newDefault */ CREATE TABLE ${table}__default PARTITION OF ${table} DEFAULT`,
  )
}
