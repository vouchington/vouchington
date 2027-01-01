import { formatTeardownOverrunDiagnostics } from '@vouchington/vitest/diagnostics'

/** Root vitest.config.mts teardownTimeout. */
export const TOOLING_TEARDOWN_TIMEOUT_MS = 20_000
export const TOOLING_HANG_GRACE_MS = 10_000
/**
 * One minute under tests-tooling.yml's 5-minute "Run tooling tests" step, so the kill and its
 * diagnostics land before the step timeout cancels the runner with no output. Local runs omit it.
 */
export const TOOLING_HANG_WALL_CLOCK_MS = 4 * 60_000
const PENDING_LIMIT = 512

const WORKER_TERMINATE_PATTERN = /Timeout terminating (?:threads|forks) worker/
const RUN_SUMMARY_PATTERN = /Test Files\s|^Ran \d+ tests? across \d+ files?\./m

export type ToolingHangOutputStream = 'stderr' | 'stdout'

export type ToolingHangWatchdogState = {
  projectGroup?: boolean
  coverageEnabled: boolean
  lastOutputAt: number
  pendingByStream: { stderr: string; stdout: string }
  sawRunSummary: boolean
  startedAt: number
  terminateWorkerAt: number | null
  wallClock: boolean
}

export type ToolingHangWatchdogDeps = {
  clearInterval: (handle: unknown) => void
  killProcessGroup: (pid: number, signal: NodeJS.Signals) => void
  now: () => number
  /** Extra kill-time diagnostics, such as the test files that never finished. */
  reportUnfinished?: () => string
  setInterval: (callback: () => void, ms: number) => unknown
  stderr: Pick<NodeJS.WriteStream, 'write'>
}

export type ToolingHangWatchdogOptions = {
  projectGroup?: boolean
  coverageEnabled?: boolean
  wallClock?: boolean
}

export function shouldKillToolingHang(state: ToolingHangWatchdogState, now: number): boolean {
  if (state.wallClock && now - state.startedAt >= TOOLING_HANG_WALL_CLOCK_MS) return true
  if (state.terminateWorkerAt !== null && now - state.terminateWorkerAt >= TOOLING_HANG_GRACE_MS) {
    return true
  }
  // A Bun project summary can precede minutes of quiet work in the next project.
  if (state.projectGroup || state.coverageEnabled) return false
  return (
    state.sawRunSummary &&
    now - state.lastOutputAt >= TOOLING_TEARDOWN_TIMEOUT_MS + TOOLING_HANG_GRACE_MS
  )
}

export function recordToolingHangOutput(
  state: ToolingHangWatchdogState,
  chunk: string,
  now: number,
  stream: ToolingHangOutputStream,
): ToolingHangWatchdogState {
  const combined = `${state.pendingByStream[stream]}${chunk}`
  const lastNl = combined.lastIndexOf('\n')
  const complete = lastNl === -1 ? '' : combined.slice(0, lastNl + 1)
  const pending = (lastNl === -1 ? combined : combined.slice(lastNl + 1)).slice(-PENDING_LIMIT)
  return {
    ...state,
    lastOutputAt: now,
    pendingByStream: { ...state.pendingByStream, [stream]: pending },
    sawRunSummary: state.sawRunSummary || RUN_SUMMARY_PATTERN.test(complete),
    terminateWorkerAt:
      state.terminateWorkerAt ?? (WORKER_TERMINATE_PATTERN.test(complete) ? now : null),
  }
}

export function startToolingHangWatchdog(
  pid: number,
  deps: ToolingHangWatchdogDeps,
  options: ToolingHangWatchdogOptions = {},
): {
  onOutput: (chunk: string, stream: ToolingHangOutputStream) => void
  stop: () => void
} {
  let state: ToolingHangWatchdogState = {
    projectGroup: options.projectGroup === true,
    coverageEnabled: options.coverageEnabled === true,
    lastOutputAt: deps.now(),
    pendingByStream: { stderr: '', stdout: '' },
    sawRunSummary: false,
    startedAt: deps.now(),
    terminateWorkerAt: null,
    wallClock: options.wallClock === true,
  }
  let killed = false
  const timer = deps.setInterval(() => {
    if (killed || !shouldKillToolingHang(state, deps.now())) return
    killed = true
    try {
      deps.stderr.write(formatTeardownOverrunDiagnostics())
      const unfinished = deps.reportUnfinished?.()
      if (unfinished) deps.stderr.write(unfinished)
    } finally {
      deps.killProcessGroup(pid, 'SIGKILL')
    }
  }, 1000)
  return {
    onOutput: (chunk, stream) => {
      state = recordToolingHangOutput(state, chunk, deps.now(), stream)
    },
    stop: () => deps.clearInterval(timer),
  }
}
