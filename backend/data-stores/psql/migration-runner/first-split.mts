/* oxlint-disable no-await-in-loop -- aligned DDL runs sequentially on one transaction connection. */
import { getDateFromUuidv7 } from '@modules/utils/ids'
import { assertPartitionMinimum } from '../partition-sizes.mts'
import { beginBoundedTransaction } from '../setup.mts'
import type { QueryExecutor } from '../types.mts'
import { parseClassifierPartitionRange } from './classifier-partition-range.mts'
import { type Family, parents, decode, attach, finish } from './first-split-ddl.mts'
export type SplitOptions = {
  marginMs: number
  safetyMs: number
  rangeDays: number
  validateTimeoutMs: number
  lockTimeoutMs: number
}
export type SplitStep = {
  family: Family
  stage: 'start' | 'validate' | 'attach' | 'deadline' | 'timeout' | 'release'
  markerName?: string
  index?: number
}
type Progress = { next?: SplitStep; deadline?: number; refusal?: 'validate_timeout' }
const day = 86_400_000
function key(table: string) {
  return table === 'user_data_requests'
    ? 'id'
    : table === 'user_data_request_attempts'
      ? 'request_id'
      : 'batch_id'
}

type State = { name: string; only_default: boolean; marker: string | null; validated: boolean }
async function readState(query: QueryExecutor, family: Family) {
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

async function prepare(
  query: QueryExecutor,
  family: Family,
  options: SplitOptions,
  now: number,
): Promise<Progress> {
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
  if (deadline <= now) return {}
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
  return { next: { family, stage: 'validate', markerName, index: 0 }, deadline }
}

export async function advanceSplit(
  query: QueryExecutor,
  step: SplitStep,
  options: SplitOptions,
  now: number,
): Promise<Progress> {
  const { family, stage, markerName } = step
  await query(`/* firstSplit:lockBudget */ SELECT set_config('lock_timeout',$1,true)`, [
    `${options.lockTimeoutMs}ms`,
  ])
  const rows = await readState(query, family)
  const marker = rows[0]!.marker
  if (!marker) {
    if (rows.some(row => !row.only_default)) return {}
    // A replay after DROP committed but before enqueue still owns the restart.
    if (stage === 'release' && markerName?.startsWith('fs_scan_'))
      return { next: { family, stage: 'start' } }
    if (stage !== 'start') return {}
    return prepare(query, family, options, now)
  }
  const { deadline, failed } = decode(marker)
  if (markerName && markerName !== marker) return {}
  const index = rows.findIndex(row => !row.validated)
  // A statement cancelled at the deadline is still a refusal, never automatic readmission.
  if (!failed && stage === 'timeout' && step.index === index) {
    await finish(query, family, marker, true)
    return { refusal: 'validate_timeout', deadline }
  }
  if (now >= deadline) {
    if (!failed && stage !== 'release')
      return { next: { family, stage: 'release', markerName: marker } }
    await finish(query, family, marker, false)
    return failed ? {} : { next: { family, stage: 'start' } }
  }
  if (failed) return { refusal: 'validate_timeout', deadline }
  if (stage === 'deadline' || stage === 'release') return { deadline }
  if (index === -1) {
    if (stage !== 'attach')
      return { next: { family, stage: 'attach', markerName: marker }, deadline }
    await attach(query, family, marker)
    await finish(query, family, marker, false)
    return {}
  }
  const next: SplitStep = { family, stage: 'validate', markerName: marker, index }
  if (stage !== 'validate' || step.index !== index) return { next, deadline }
  const timeout = Math.min(options.validateTimeoutMs, deadline - now)
  await query(`/* firstSplit:scanBudget */ SELECT set_config('statement_timeout',$1,true)`, [
    `${timeout}ms`,
  ])
  await query(
    `/* firstSplit:validate */ ALTER TABLE ${parents(family)[index]}__default VALIDATE CONSTRAINT ${marker}`,
  )
  return {
    next:
      index + 1 === rows.length
        ? { family, stage: 'attach', markerName: marker }
        : { ...next, index: index + 1 },
  }
}

export async function runSplitStep(
  step: SplitStep,
  options: SplitOptions,
  begin = beginBoundedTransaction,
): Promise<Progress & { defer?: boolean }> {
  try {
    await using query = await begin({ connectionTimeoutMs: 5000, statementTimeoutMs: 15000 })
    const progress = await advanceSplit(query, step, options, Date.now())
    await query.commit()
    return progress
  } catch (err) {
    const code = err instanceof Error && 'code' in err ? err.code : null
    if (code === '55P03' || code === '40001' || code === '40P01') return { next: step, defer: true }
    if (code === '57014' && step.stage === 'validate')
      return runSplitStep({ ...step, stage: 'timeout' }, options, begin)
    throw err
  }
}
