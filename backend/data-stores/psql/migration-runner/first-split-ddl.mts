/* oxlint-disable no-await-in-loop -- aligned DDL runs sequentially on one transaction connection. */
import { getDateFromUuidv7 } from '@modules/utils/ids'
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

const day = 86_400_000
function key(table: string) {
  return table === 'user_data_requests'
    ? 'id'
    : table === 'user_data_request_attempts'
      ? 'request_id'
      : 'batch_id'
}

type State = { name: string; only_default: boolean; marker: string | null; validated: boolean }
export async function readState(query: QueryExecutor, family: Family) {
  const names = parents(family)
  const { rows } = await query<State>(
    `/* firstSplit:state */
 SELECT parent.relname AS name, NOT EXISTS (
   SELECT 1 FROM pg_inherits i WHERE i.inhparent=parent.oid AND i.inhrelid<>part.partdefid
 ) AS only_default, c.conname AS marker, c.convalidated AS validated
 FROM pg_class parent JOIN pg_partitioned_table part ON part.partrelid=parent.oid
 JOIN pg_class child ON child.oid=part.partdefid AND child.relname=parent.relname::text || '__default'
 LEFT JOIN pg_constraint c ON c.conrelid=child.oid AND c.contype='c'
 AND c.conname ~ '^fs_(scan|validate_timeout)_'
 WHERE parent.relnamespace=current_schema()::regnamespace AND parent.relname=ANY($1::name[])
 ORDER BY array_position($1::name[], parent.relname)`,
    [names],
  )
  if (
    rows.length !== names.length ||
    rows.some((row, i) => row.name !== names[i] || row.marker !== rows[0]?.marker)
  )
    throw new Error('Missing or inconsistent aligned DEFAULT partitions')
  return rows
}

export async function prepare(
  query: QueryExecutor,
  family: Family,
  options: { marginMs: number; safetyMs: number; rangeDays: number },
  now: number,
) {
  await assertPartitionMinimum(query, family)
  const probes = parents(family).map(
    table =>
      `(SELECT ${key(table)} AS id FROM ONLY ${table}__default ORDER BY ${key(table)} DESC LIMIT 1)`,
  )
  const { rows } = await query<{ id: string }>(
    `/* firstSplit:maximum */ SELECT id FROM (${probes.join(' UNION ALL ')}) maxima ORDER BY id DESC LIMIT 1`,
  )
  const maximum = rows[0] && getDateFromUuidv7(rows[0].id)
  if (!maximum) throw new Error('Missing UUIDv7 maximum for first split')
  // Operator retirement and child names use whole UTC days. Round the margin up, never down.
  const bound = Math.ceil((maximum.getTime() + options.marginMs) / day) * day
  const deadline = bound - options.safetyMs
  if (deadline <= now) return null
  const range = parseClassifierPartitionRange({
    fromDate: new Date(bound).toISOString().slice(0, 10),
    toDate: new Date(bound + options.rangeDays * day).toISOString().slice(0, 10),
  })
  const markerName = `fs_scan_${range.nameSuffix}_${deadline}`
  for (const table of parents(family)) {
    // no-mistakes-disable-next-line query-reached-per-item: one ALTER per fixed family member installs the same exclusion proof atomically.
    await query(
      `/* firstSplit:add */ ALTER TABLE ${table}__default ADD CONSTRAINT ${markerName} CHECK (${key(table)} < '${range.fromId}'::uuid) NOT VALID`,
    )
  }
  return { markerName, deadline }
}
