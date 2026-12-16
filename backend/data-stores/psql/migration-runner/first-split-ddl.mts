/* oxlint-disable no-await-in-loop -- aligned DDL runs sequentially on one transaction connection. */
import { assertPartitionMinimum } from '../partition-sizes.mts'
import type { QueryExecutor } from '../types.mts'
import { CLASSIFIER_RESULT_TABLES } from './classifier-partition-catalog.mts'
import { parseClassifierPartitionRange } from './classifier-partition-range.mts'
import { TABLES } from './operator-user-data-request-catalog.mts'

export type Family = 'classifier' | 'user-data-request'
const classifier = [
  'classifier_decision_batch_candidates',
  ...CLASSIFIER_RESULT_TABLES.filter(name => name !== 'classifier_decision_batch_candidates'),
]
export const parents = (family: Family) => (family === 'classifier' ? classifier : TABLES)
// All markers are installed together. PostgreSQL records completion of each scan in convalidated.
export function decode(marker: string) {
  const match = /^fs_(scan|validate_timeout)_r_(\d{8})_(\d{8})_(\d{1,15})$/.exec(marker)
  if (!match) throw new Error('Invalid first split marker')
  const date = (value: string) => value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
  const range = parseClassifierPartitionRange({
    fromDate: date(match[2]!),
    toDate: date(match[3]!),
  })
  return { range, deadline: Number(match[4]), failed: match[1] === 'validate_timeout' }
}

export async function attach(query: QueryExecutor, family: Family, marker: string) {
  const { range } = decode(marker)
  await assertPartitionMinimum(query, family, true)
  for (const table of parents(family)) {
    const child = `${table}__${range.nameSuffix}`
    // no-mistakes-disable-next-line query-reached-per-item: create one empty child per aligned parent, referenced tables first.
    await query(`/* firstSplit:create */ CREATE TABLE ${child} (LIKE ${table} INCLUDING ALL)`)
    // no-mistakes-disable-next-line query-reached-per-item: each ATTACH uses its validated DEFAULT proof.
    await query(
      `/* firstSplit:attach */ ALTER TABLE ${table} ATTACH PARTITION ${child} FOR VALUES FROM ('${range.fromId}') TO ('${range.toId}')`,
    )
  }
}

export async function finish(
  query: QueryExecutor,
  family: Family,
  marker: string,
  timeout: boolean,
) {
  for (const table of parents(family)) {
    // Keep the refusal visible until cleanup without restricting writes, even if the
    // validation timed out exactly at the deadline. The replacement needs no table scan.
    const action = timeout
      ? `DROP CONSTRAINT ${marker}, ADD CONSTRAINT ${marker.replace('fs_scan_', 'fs_validate_timeout_')} CHECK (true) NOT VALID`
      : `DROP CONSTRAINT ${marker}`
    // no-mistakes-disable-next-line query-reached-per-item: release or mark all aligned checks in the same commit.
    await query(`/* firstSplit:finish */ ALTER TABLE ${table}__default ${action}`)
  }
}
