import { addGracefulShutdownDrainCallback } from '@data-stores/graceful-shutdown'

const BASE_DELAY_MS = 1_000
const MAX_DELAY_MS = 30_000

export type BloomInvalidation = {
  /** A later failure for the same ready key joins the pending retry. */
  readyKey: string
  /** Makes the filter unready. Resolves to whether a covering rebuild is needed. */
  makeUnready: () => Promise<boolean>
  enqueueCoveringRebuild: () => Promise<unknown>
  onError: (err: Error) => void
}

type PendingInvalidation = BloomInvalidation & { invalidated: boolean }

// Lost on a process restart. Entries, not failed adds, bound the memory.
const pending = new Map<string, PendingInvalidation>()
let timer: NodeJS.Timeout | undefined
let running: Promise<void> | undefined
let failedPasses = 0

/**
 * Make a filter unready after a failed add, then ask for a covering rebuild. A step that fails is
 * retried until it succeeds, and only the first failure of a pending ready key is reported. Never
 * throws.
 */
export async function invalidateThenRebuildBloom(task: BloomInvalidation): Promise<void> {
  let invalidated = false
  try {
    const rebuildNeeded = await task.makeUnready()
    invalidated = true
    if (rebuildNeeded) await task.enqueueCoveringRebuild()
  } catch (err) {
    const existing = pending.get(task.readyKey)
    // A new object, so a retry that is in flight cannot settle this failure.
    pending.set(task.readyKey, {
      ...task,
      invalidated: invalidated && (existing?.invalidated ?? true),
    })
    if (!existing) task.onError(err instanceof Error ? err : new Error(String(err)))
    schedule()
  }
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
 * One command at a time, so a recovering Valkey is not flooded, and every marker is removed before
 * any rebuild is queued. A failure ends its step and moves that entry behind the others.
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
      await entry.enqueueCoveringRebuild()
    } catch {
      moveToBack(entry)
      break
    }
    if (pending.get(entry.readyKey) === entry) pending.delete(entry.readyKey)
    progressed = true
  }
  failedPasses = progressed || pending.size === 0 ? 0 : failedPasses + 1
}

function moveToBack(entry: PendingInvalidation): void {
  if (pending.get(entry.readyKey) !== entry) return
  pending.delete(entry.readyKey)
  pending.set(entry.readyKey, entry)
}

// The last attempt before the clients close.
addGracefulShutdownDrainCallback(retryPendingBloomInvalidationsNow)
