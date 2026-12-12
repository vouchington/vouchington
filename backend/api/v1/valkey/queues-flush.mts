import {
  closeAndUnregisterGlideMQInstance,
  createMaintenanceQueue,
  workerQueueCommandClient,
  workerQueuePrefix,
} from '@data-stores/valkey-glide-mq'
import onError from '@modules/on-error'
import { allLiveWorkerQueueNames } from '@modules/worker-queue-inventory'
import pMap from 'p-map'
import { scanAndUnlinkKeys, type ScanAndUnlinkKeysClient } from 'valkyries'

const OBLITERATE_CONCURRENCY = 8

export function getQueueFlushTargetPrefixes(
  prefix: string | undefined = workerQueuePrefix,
): string[] {
  const namespace = prefix ?? 'glide'
  return [
    ...[...new Set(allLiveWorkerQueueNames())].map(name => `${namespace}:{${name}}:`),
    `${namespace}:usage:`,
  ]
}

/**
 * Obliterates every live queue (jobs, streams, scheduler state — all
 * queue-owned keys), then separately SCAN+UNLINKs `glide:usage:*` keys, since usage-tracking keys
 * are written by GlideMQ but aren't covered by any single queue's `obliterate()`.
 *
 * `Queue.obliterate()` reports no count, so `keysRemoved` stays `null` here even though real keys
 * are removed — matching the `null` convention `@services/valkey-admin/flush.mts` uses for other
 * mechanisms that don't report a count (`clearAllCaches`, `RateLimiter.invalidate`).
 * Every started obliteration settles before handle cleanup begins. Successfully closed temporary
 * handles unregister immediately; close failures remain registered for shutdown retry and fail the
 * flush, aggregated with an obliteration failure when both occur.
 */
export async function flushQueues(
  signal?: AbortSignal,
  client: ScanAndUnlinkKeysClient = workerQueueCommandClient,
): Promise<{ concern: 'queues'; keysRemoved: number | null }> {
  signal?.throwIfAborted()
  const targets = allLiveWorkerQueueNames().map(name => createMaintenanceQueue(name))
  let obliterateError: Error | undefined

  try {
    await pMap(
      targets,
      async queue => {
        signal?.throwIfAborted()
        await queue.obliterate({ force: true })
        signal?.throwIfAborted()
      },
      { concurrency: OBLITERATE_CONCURRENCY, stopOnError: false },
    )
  } catch (err) {
    obliterateError =
      signal?.aborted &&
      err instanceof AggregateError &&
      err.errors.length > 0 &&
      err.errors.every(member => member === signal.reason)
        ? toError(signal.reason)
        : toError(err)
  }

  const closeResults = await Promise.allSettled(targets.map(closeAndUnregisterGlideMQInstance))
  const closeErrors = closeResults.flatMap(result =>
    result.status === 'rejected' ? [toError(result.reason)] : [],
  )
  if (obliterateError && !(signal?.aborted && obliterateError === signal.reason)) {
    onError(obliterateError)
  }
  if (closeErrors.length > 0) {
    throw new AggregateError(
      obliterateError ? [obliterateError, ...closeErrors] : closeErrors,
      'Queue flush handle cleanup failed',
    )
  }
  if (obliterateError) throw obliterateError

  signal?.throwIfAborted()
  try {
    await scanUnlinkUsageKeys(client, signal)
  } catch {
    signal?.throwIfAborted()
    // scanAndUnlinkKeys() already reports failures through valkyries' error handler, which
    // `@data-stores/valkey-core/app-integration` routes to onError(), so don't report again here;
    // treat usage-key cleanup as best-effort bookkeeping so a transient Valkey error doesn't turn
    // an otherwise-successful queue obliteration into a failed flush.
  }

  return { concern: 'queues', keysRemoved: null }
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

export async function scanUnlinkUsageKeys(
  client: ScanAndUnlinkKeysClient = workerQueueCommandClient,
  signal?: AbortSignal,
): Promise<number> {
  const { unlinkedKeys } = await scanAndUnlinkKeys(
    client,
    `${workerQueuePrefix ?? 'glide'}:usage:*`,
    { signal },
  )
  return unlinkedKeys
}
