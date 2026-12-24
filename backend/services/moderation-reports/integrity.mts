import onError from '@modules/on-error'
import { isFeatureFlagEnabled } from '@services/feature-flags'
import { decorateModerationEnqueueError } from './enqueue-observability.mts'

/**
 * Fire-and-forget: enqueue a report-integrity check for the given entity after
 * a new moderation report is created. Uses debounce deduplication so rapid
 * reports on the same entity collapse into one check job. Does nothing while
 * `reportIntegrityDetection` is off.
 */
export function enqueueReportIntegrityCheck(entityType: string, entityId: string): void {
  isFeatureFlagEnabled('reportIntegrityDetection')
    .then(async enabled => {
      if (!enabled) return
      const { enqueueReportIntegrityCheck: enqueue } =
        await import('@queues/vote-aggregation/enqueues/report-integrity')
      await enqueue(entityType, entityId)
    })
    /* v8 ignore start -- fire-and-forget error handler; covered by process-level onError integration */
    .catch((err: unknown) =>
      onError(
        decorateModerationEnqueueError(
          err instanceof Error ? err : new Error(String(err), { cause: err }),
          { stage: 'report-integrity', entityType, entityId },
        ),
      ),
    )
  /* v8 ignore stop */
}
