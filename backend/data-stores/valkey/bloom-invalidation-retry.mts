import { addGracefulShutdownDrainCallback } from '@data-stores/graceful-shutdown'
import { runReportedByBloomRetry } from './bloom-invalidation-enqueue-context.mts'
import { bloomValkeyClient } from './clients.mts'

const BASE_DELAY_MS = 1_000
const MAX_DELAY_MS = 30_000

export type BloomInvalidation = {
  /** A later failure for the same ready key joins the pending retry. */
  readyKey: string
  /**
   * Makes the filter unready. Resolves to whether a covering rebuild is needed. Only the first
   * attempt reads the answer: a retried invalidation always queues one.
   */
  makeUnready: () => Promise<boolean>
  enqueueCoveringRebuild: () => Promise<unknown>
  onError: (err: Error) => void
}

type PendingInvalidation = BloomInvalidation & { invalidated: boolean }

// Lost on a process restart. Entries, not failed adds, bound the memory.
const pending = new Map<string, PendingInvalidation>()
// Pending ready keys whose failed enqueue has been reported.
const reportedRebuildFailures = new Set<string>()
let timer: NodeJS.Timeout | undefined
let running: Promise<void> | undefined
let failedPasses = 0

/**
 * Make a filter unready after a failed add, then ask for a covering rebuild. A step that fails is
 * retried until it succeeds. A pending ready key reports its first failure, and its first failed
 * enqueue if an invalidation failed before that. Never throws.
 */
export async function invalidateThenRebuildBloom(task: BloomInvalidation): Promise<void> {
  let invalidated = false
  try {
    const rebuildNeeded = await task.makeUnready()
    invalidated = true
    if (rebuildNeeded) await runReportedByBloomRetry(task.enqueueCoveringRebuild)
  } catch (err) {
    const existing = pending.get(task.readyKey)
    // A new object, so a retry that is in flight cannot settle this failure.
    pending.set(task.readyKey, {
      ...task,
      invalidated: invalidated && (existing?.invalidated ?? true),
    })
    if (invalidated) reportRebuildFailure(task, err)
    else if (!existing) task.onError(toError(err))
    schedule()
  }
}

/**
 * After a failed add: unlink the ready marker and the token of any running rebuild, then ask for a
 * rebuild if either existed. One `UNLINK`, which Valkey still accepts when it is out of memory and
 * refuses the writes that made the add fail. A step that fails is retried in this process, so until
 * it succeeds the filter can stay ready without the key. A retried `UNLINK` asks for a rebuild even
 * if neither key existed. Never throws.
 *
 * Used instead of the `valkyries` invalidation, which sends every failure to the Valkey error handler
 * and requests a rebuild outside this retry's reporting.
 */
export async function unlinkBloomReadyThenRebuild(input: {
  readyKey: string
  tokenKey: string
  enqueueCoveringRebuild: () => Promise<unknown>
  onError: (err: Error) => void
}): Promise<void> {
  await invalidateThenRebuildBloom({
    readyKey: input.readyKey,
    makeUnready: async () => (await bloomValkeyClient.unlink([input.readyKey, input.tokenKey])) > 0,
    enqueueCoveringRebuild: input.enqueueCoveringRebuild,
    onError: input.onError,
  })
}

/** Run a pass now, after any pass that is already running. */
export async function retryPendingBloomInvalidationsNow(): Promise<void> {
  await running
  await runPass()
}

function schedule(): void {
  if (timer || running || pending.size === 0) return
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** failedPasses)
  // Jitter keeps the processes that saw the same outage from returning to Valkey together.
  timer = setTimeout(runPass, ceiling * (0.5 + Math.random() / 2)).unref()
}

function runPass(): Promise<void> {
  clearTimeout(timer)
  timer = undefined
  running ??= retryPending().finally(() => {
    running = undefined
    schedule()
  })
  return running
}

/**
 * One command at a time, so a recovering Valkey is not flooded. Invalidations run first, but a failed
 * one does not hold back the rebuilds of entries already invalidated. A failure ends its step and
 * moves that entry behind the others.
 */
async function retryPending(): Promise<void> {
  let progressed = false
  for (const entry of [...pending.values()]) {
    if (entry.invalidated) continue
    try {
      // oxlint-disable-next-line no-await-in-loop -- one command at a time on purpose.
      await entry.makeUnready()
    } catch {
      moveToBack(entry)
      break
    }
    entry.invalidated = true
    progressed = true
  }
  for (const entry of [...pending.values()]) {
    if (!entry.invalidated) continue
    try {
      // oxlint-disable-next-line no-await-in-loop -- one command at a time on purpose.
      await runReportedByBloomRetry(entry.enqueueCoveringRebuild)
    } catch (err) {
      reportRebuildFailure(entry, err)
      moveToBack(entry)
      break
    }
    if (pending.get(entry.readyKey) === entry) {
      pending.delete(entry.readyKey)
      reportedRebuildFailures.delete(entry.readyKey)
    }
    progressed = true
  }
  failedPasses = progressed || pending.size === 0 ? 0 : failedPasses + 1
}

function reportRebuildFailure(task: BloomInvalidation, err: unknown): void {
  if (reportedRebuildFailures.has(task.readyKey)) return
  reportedRebuildFailures.add(task.readyKey)
  task.onError(toError(err))
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err))
}

function moveToBack(entry: PendingInvalidation): void {
  if (pending.get(entry.readyKey) !== entry) return
  pending.delete(entry.readyKey)
  pending.set(entry.readyKey, entry)
}

// The last attempt before the clients close.
addGracefulShutdownDrainCallback(retryPendingBloomInvalidationsNow)
