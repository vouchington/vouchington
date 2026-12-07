import type { JunitFile } from './junit.mts'

export type PlanJson = {
  selected_tests?: Array<string | { test_file: string }>
  fallback_triggered?: boolean
  fallback_reason?: string | null
  warnings?: Array<{ type: string; file?: string; line?: number }>
}

export type PlanWarning = { type: string; file: string | null; line: number | null }

/** A plan the planner failed to produce: its exit code (null when unrecorded) and the end of its stderr. */
export type PlanError = { error: string; exitCode: number | null; stderrTail: string }

export type Measurement = {
  totalFiles: number
  plannedFiles: number
  unplannedFiles: number
  fallback: boolean
  fallbackReason: string | null
  warnings: PlanWarning[]
  savedSeconds: number
  totalSeconds: number
  /** Unplanned files that failed: failures the plan would have hidden. */
  misses: string[]
  /** Planned files that failed: the denominator for the miss rate. */
  plannedFailures: string[]
  /** Set when the planner failed and the run is counted as a full suite. */
  plannerError: PlanError | null
}

export const plannerErrorReason = 'full suite (planner error)'

function sameFile(planned: string, ran: string): boolean {
  return planned === ran || planned.endsWith(`/${ran}`) || ran.endsWith(`/${planned}`)
}

/**
 * Compares the files a full run executed with the files the plan selected. A plan that fell back
 * to the full suite plans every file, so it saves nothing and cannot miss.
 */
export function measure(plan: PlanJson, files: readonly JunitFile[]): Measurement {
  const fallback = plan.fallback_triggered === true
  const selected = (plan.selected_tests ?? []).map(test =>
    typeof test === 'string' ? test : test.test_file,
  )
  const planned = (file: JunitFile) =>
    fallback || selected.some(candidate => sameFile(candidate, file.file))
  const unplanned = files.filter(file => !planned(file))
  return {
    totalFiles: files.length,
    plannedFiles: files.length - unplanned.length,
    unplannedFiles: unplanned.length,
    fallback,
    fallbackReason: plan.fallback_reason ?? null,
    warnings: (plan.warnings ?? []).map(({ type, file, line }) => ({
      type,
      file: file ?? null,
      line: line ?? null,
    })),
    savedSeconds: unplanned.reduce((sum, file) => sum + file.seconds, 0),
    totalSeconds: files.reduce((sum, file) => sum + file.seconds, 0),
    misses: unplanned.flatMap(file => (file.failed ? [file.file] : [])),
    plannedFailures: files.flatMap(file => (planned(file) && file.failed ? [file.file] : [])),
    plannerError: null,
  }
}

/** A planner error or timeout runs the full suite: 0% saved, no misses. */
export function plannerErrorRun(error: PlanError, files: readonly JunitFile[]): Measurement {
  return {
    ...measure({ fallback_triggered: true, fallback_reason: plannerErrorReason }, files),
    plannerError: error,
  }
}
