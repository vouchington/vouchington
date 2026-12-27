import { pagedDispatchBackoffStrategies } from '@data-stores/valkey-glide-mq/paged-dispatcher'
import {
  PAGED_DISPATCHER_MAX_STALLED_COUNT,
  withPagedDispatcherStallBudget,
} from '@data-stores/valkey-glide-mq/worker-stall-budget'
import { watchIdleOrderingGroup } from '@data-stores/valkey-glide-mq/idle-ordering-group'
import { VOTE_AGGREGATION_DOMAIN } from '@queues/background/enqueues/vote-aggregation-jobs'
import { createWorker } from '@data-stores/valkey-glide-mq'
import { observeActivityPubInboxReservations } from '@data-stores/valkey-glide-mq/activitypub-inbox-reservations'
import onError from '@modules/on-error'
import { getDeployEnvironment } from '@vouchington/utils/deploy-environment'
import { getWorkerConcurrency } from '@vouchington/utils/worker-concurrency'
import { BACKGROUND_QUEUE_NAME, type BackgroundDomain } from '@queues/background/config'
import { getBackgroundWorkerBaseline } from '@queues/background/enqueues/registry'
import type { BackgroundHandler } from '@queues/background/types'
import { watchQueueDomainControls } from '@services/queue-domain-controls'
import { buildHandlerMap } from '../processors/handler-map.mts'
import { createBackgroundProcessor } from '../processors.mts'

// A staging worker has 4 read and 4 write connections. Many more jobs at once, as after a schema
// rebuild, wait too long for one and fail.
const STAGING_CONCURRENCY = 16

export type BackgroundWorkerOptions = {
  /** Every domain's handlers; the runtime definition passes `BACKGROUND_HANDLERS`. */
  handlers: readonly BackgroundHandler[]
  /** Serve only these domains; a job of another domain parks. Tests use it; production serves all. */
  domains?: readonly BackgroundDomain[]
  /** An isolated key prefix, for tests that must not touch the shared queue. */
  prefix?: string
  concurrency?: number
}

/**
 * One worker for every domain in the `background` queue. Its concurrency is the combined baseline of
 * the domains it replaced (less on staging), and it follows pause changes published for those domains.
 */
export function createBackgroundWorker(options: BackgroundWorkerOptions) {
  const baseline =
    getDeployEnvironment() === 'staging' ? STAGING_CONCURRENCY : getBackgroundWorkerBaseline()
  const processor = createBackgroundProcessor(buildHandlerMap(options.handlers, options.domains))
  const inboxEvents = observeActivityPubInboxReservations(BACKGROUND_QUEUE_NAME, options.prefix)
  const worker = createWorker(
    BACKGROUND_QUEUE_NAME,
    withPagedDispatcherStallBudget(BACKGROUND_QUEUE_NAME, processor, options.prefix),
    {
      dedicatedCommandClient: true,
      backoffStrategies: pagedDispatchBackoffStrategies(),
      maxStalledCount: PAGED_DISPATCHER_MAX_STALLED_COUNT,
      ...(options.prefix ? { prefix: options.prefix } : {}),
      concurrency:
        options.concurrency ?? getWorkerConcurrency('background', { baseline, max: baseline * 4 }),
    },
  )
  const stopRecovery = watchIdleOrderingGroup(
    BACKGROUND_QUEUE_NAME,
    VOTE_AGGREGATION_DOMAIN.domain,
    options.prefix,
  )
  closePauseWatcherWithWorker(worker)
  const closeWorker = worker.close
  worker.close = async function closeWorkerAndInboxEvents(force?: boolean): Promise<void> {
    try {
      await closeWorker.call(worker, force)
    } finally {
      await Promise.all([stopRecovery(), inboxEvents.close()])
    }
  }
  return worker
}

// The pause cache expires on its own, so a failed subscription only lengthens the pause window.
function closePauseWatcherWithWorker(worker: { close(force?: boolean): Promise<void> }): void {
  const watcher = watchQueueDomainControls().catch((err: unknown) => {
    onError(err instanceof Error ? err : new Error('Pause watcher failed', { cause: err }))
    return null
  })
  const closeWorker = worker.close
  worker.close = async function closeWorkerAndWatcher(force?: boolean): Promise<void> {
    try {
      await closeWorker.call(worker, force)
    } finally {
      await (await watcher)?.close()
    }
  }
}
