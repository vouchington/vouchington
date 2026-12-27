import { vi } from 'vitest'
import type * as UrlBlocklistBatches from '../services/urls-domains-blacklist/bloom-filter-batches.mts'

const pauseKey = 'vouchaBlocklistBloomSnapshotPause'

type PauseSlot = { action?: () => Promise<void> }

function pauseSlot(): PauseSlot {
  const globals = globalThis as typeof globalThis & { [pauseKey]?: PauseSlot }
  globals[pauseKey] ??= {}
  return globals[pauseKey]
}

/** Arms a one-shot pause that runs after the next wrapped blocklist snapshot is read. */
export function pauseAfterBlocklistBloomSnapshot(action: () => Promise<void>): void {
  pauseSlot().action = action
}

export function clearBlocklistBloomSnapshotPause(): void {
  pauseSlot().action = undefined
}

/** Wraps the loaded batch stream so an armed pause runs after that snapshot is read. */
export function installUrlBlocklistBloomSnapshotPause(
  batches: typeof UrlBlocklistBatches,
): () => void {
  const readBatches = batches.urlBlocklistBatchesFromDb
  const spy = vi
    .spyOn(batches, 'urlBlocklistBatchesFromDb')
    // oxlint-disable-next-line vitest/prefer-mock-return-shorthand -- each rebuild needs a new generator; one shared value is exhausted after the first
    .mockImplementation(() => withBlocklistBloomSnapshotPause(readBatches()))
  return () => spy.mockRestore()
}

/** Yields the snapshot, then runs the armed pause before the rebuild can publish ready. */
async function* withBlocklistBloomSnapshotPause<T>(batches: AsyncIterable<T>): AsyncGenerator<T> {
  yield* batches
  const action = pauseSlot().action
  pauseSlot().action = undefined
  if (action) await action()
}
