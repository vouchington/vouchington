import { clampRateLimitDelayMs, UnrecoverableError } from '@vouchington/queue-errors'
import { settleMissingReplicaRow } from '@modules/queue-errors/replica-row-missing'
import { getPauseRecheckMs } from '@queues/background/config'
import { getBackgroundJob } from '@queues/background/enqueues/registry'
import type { BackgroundHandler, BackgroundJobDefinition } from '@queues/background/types'
import { isQueueDomainPaused } from '@services/queue-domain-controls'
import { Worker, type Job } from 'glide-mq'

/** A registered job this worker was not asked to serve waits here until a worker that serves it runs. */
const UNSERVED_JOB_PARK_MS = 24 * 60 * 60_000

/**
 * The shared worker's processor: runs the handler registered for the job's name unless the job's
 * domain is paused, and turns every provider rate-limit signal into a deferral of that job or its
 * group. `Worker.RateLimitError` and `worker.rateLimit()` would idle the whole shared worker, so
 * neither ever reaches GlideMQ from here.
 */
export function createBackgroundProcessor(handlers: ReadonlyMap<string, BackgroundHandler>) {
  return async function processBackgroundJob(job: Job): Promise<unknown> {
    const handler = handlers.get(job.name)
    if (!handler) return rejectUnservedJob(job)
    if (await isQueueDomainPaused(handler.job.domain))
      return deferJob(job, handler.job, getPauseRecheckMs())
    try {
      return await settleMissingReplicaRow(job, () => handler.handle(job))
    } catch (err) {
      if (!(err instanceof Worker.RateLimitError)) throw err
      return deferJob(
        job,
        handler.job,
        clampRateLimitDelayMs((err as { delayMs?: number }).delayMs),
      )
    }
  }
}

/**
 * Defers one job without spending an attempt. A domain whose group shares one external limit parks
 * the group, so its other jobs wait too and nothing activates in the meantime; any other domain,
 * including a domain group with job-scoped deferral, delays only this job, which re-checks on its
 * next activation.
 */
function deferJob(job: Job, definition: BackgroundJobDefinition, delayMs: number): Promise<never> {
  if (definition.deferral === 'group' && job.groupKey === definition.domain) {
    return job.rateLimitGroup(delayMs)
  }
  return job.moveToDelayed(Date.now() + delayMs)
}

function rejectUnservedJob(job: Job): Promise<never> {
  if (getBackgroundJob(job.name)) return job.moveToDelayed(Date.now() + UNSERVED_JOB_PARK_MS)
  throw new UnrecoverableError(`Unknown background job: ${job.name}`)
}
