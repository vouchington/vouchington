import onError from '@modules/on-error'
import { decorateModerationEnqueueError } from './enqueue-observability.mts'

export function enqueueReportJudgementIfContextChanged(
  reportId: string,
  entityType: string,
  entityId: string,
): void {
  // Refresh only when the report context changed enough to affect judgement guidance.
  import('@services/moderation-reports/judgement-refresh')
    .then(async ({ shouldRefreshReportJudgementForEntity }) => {
      const { refresh, context } = await shouldRefreshReportJudgementForEntity(
        entityType as import('./config.mts').ModerationReportEntityType,
        entityId,
      )
      if (!refresh) return
      const { enqueueReportJudgement } = await import('@queues/ai-agents/enqueues/report-judgement')
      await enqueueReportJudgement(entityType, entityId, reportId, null, context.contextHash)
    })
    /* v8 ignore start -- fire-and-forget error handler; covered by process-level onError integration */
    .catch((err: unknown) =>
      onError(
        decorateModerationEnqueueError(
          err instanceof Error ? err : new Error(String(err), { cause: err }),
          {
            stage: 'report-judgement',
            reportId,
            entityType,
            entityId,
          },
        ),
      ),
    )
  /* v8 ignore stop */
}
