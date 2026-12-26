import { clampRateLimitDelayMs, UnrecoverableError } from '@vouchington/queue-errors'
import { settleMissingReplicaRow } from '@modules/queue-errors/replica-row-missing'
import { getPauseRecheckMs } from '@queues/background-cpu/config'
import { getBackgroundCpuJob } from '@queues/background-cpu/enqueues/registry'
import type { BackgroundCpuHandler, BackgroundCpuJobDefinition } from '@queues/background-cpu/types'
import {
  extendCpuProviderCooldownMs,
  getCpuProviderCooldownRemainingMs,
} from '@services/embeddings/provider-cooldown'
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
export function createBackgroundCpuProcessor(handlers: ReadonlyMap<string, BackgroundCpuHandler>) {
  return async function processBackgroundCpuJob(job: Job): Promise<unknown> {
    const handler = handlers.get(job.name)
    if (!handler) return rejectUnservedJob(job)
    if (await isQueueDomainPaused(handler.job.domain))
      return deferJob(job, handler.job, getPauseRecheckMs())
    return runWithProviderCooldown(job, handler)
  }
}

async function runWithProviderCooldown(job: Job, handler: BackgroundCpuHandler): Promise<unknown> {
  // Only Gemini handlers use an external provider lane. Other CPU domains must remain
  // independent of the rate-limiter Valkey connection.
  const groupKey =
    handler.job.domain === 'gemini-embeddings'
      ? job.groupKey?.startsWith('gemini-embeddings:creation:')
        ? 'gemini-embeddings:creation'
        : job.groupKey
      : undefined
  const remainingMs = groupKey ? await getCpuProviderCooldownRemainingMs(groupKey) : null
  if (remainingMs) return job.moveToDelayed(Date.now() + remainingMs)
  try {
    return await settleMissingReplicaRow(job, () => handler.handle(job))
  } catch (err) {
    if (!(err instanceof Worker.RateLimitError)) throw err
    return deferProviderRateLimitedJob(
      job,
      clampRateLimitDelayMs((err as { delayMs?: number }).delayMs),
      groupKey,
      handler.job,
    )
  }
}

/**
 * A paused domain with a shared group parks that group; a domain with independent lanes delays
 * only the current job. The job rechecks the durable pause control when it activates again.
 */
function deferJob(
  job: Job,
  definition: BackgroundCpuJobDefinition,
  delayMs: number,
): Promise<never> {
  if (definition.deferral === 'group' && job.groupKey === definition.domain) {
    return job.rateLimitGroup(delayMs)
  }
  return job.moveToDelayed(Date.now() + delayMs)
}

/** A provider 429 persists the lane's cooldown without idling the shared worker. */
async function deferProviderRateLimitedJob(
  job: Job,
  delayMs: number,
  groupKey: string | undefined,
  definition: BackgroundCpuJobDefinition,
): Promise<never> {
  if (groupKey) {
    const remainingMs = await extendCpuProviderCooldownMs(groupKey, delayMs)
    return job.moveToDelayed(Date.now() + remainingMs)
  }
  if (definition.domain !== 'gemini-embeddings') return deferJob(job, definition, delayMs)
  return job.moveToDelayed(Date.now() + delayMs)
}

function rejectUnservedJob(job: Job): Promise<never> {
  if (getBackgroundCpuJob(job.name)) return job.moveToDelayed(Date.now() + UNSERVED_JOB_PARK_MS)
  throw new UnrecoverableError(`Unknown background-cpu job: ${job.name}`)
}
