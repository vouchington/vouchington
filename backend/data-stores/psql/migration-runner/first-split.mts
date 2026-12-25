import {
  isDeadlockDetected,
  isLockNotAvailable,
  isSerializationFailure,
} from '@vouchington/postgres'
import { beginBoundedTransaction } from '../setup.mts'
import type { QueryExecutor } from '../types.mts'
import {
  type Family,
  prepare,
  readState,
  parents,
  decode,
  attach,
  finish,
} from './first-split-ddl.mts'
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
    const plan = await prepare(query, family, options, now)
    if (!plan) return {}
    return {
      next: { family, stage: 'validate', markerName: plan.markerName, index: 0 },
      deadline: plan.deadline,
    }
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
    if (isLockNotAvailable(err) || isSerializationFailure(err) || isDeadlockDetected(err))
      return { next: step, defer: true }
    if (err instanceof Error && 'code' in err && err.code === '57014' && step.stage === 'validate')
      return runSplitStep({ ...step, stage: 'timeout' }, options, begin)
    throw err
  }
}
