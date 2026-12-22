import type { QueryExecutor } from '@data-stores/psql'
import { waitForBlockedTestWriters } from './postgres-lock-wait.mts'

/** Release the holder when its contender queues or finishes unfenced. Check the outcome after commit. */
export async function waitForContendingWrite(
  holder: QueryExecutor,
  marker: string,
  operation: Promise<unknown>,
) {
  const controller = new AbortController()
  try {
    await Promise.race([waitForBlockedTestWriters(holder, marker, 1, controller.signal), operation])
  } finally {
    controller.abort()
  }
}
