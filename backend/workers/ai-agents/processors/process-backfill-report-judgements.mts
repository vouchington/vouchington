import {
  enqueueBackfillReportJudgementsContinuation,
  enqueueBulkReportJudgements,
} from '@queues/ai-agents/enqueues/report-judgement'
import type { BackfillReportJudgementsJobData } from '@queues/ai-agents/types'
import { listMissingReportJudgementPage } from '@services/moderation-reports/judgement-backfill-page'
import { getModerationReportsWorkLimit } from '@services/moderation-reports/work-limits'

const targetKinds = [
  'post',
  'user',
  'url_hostname',
  'rss_feed_item',
] as const satisfies readonly BackfillReportJudgementsJobData['target_kind'][]

export async function processBackfillReportJudgements(
  cursor: BackfillReportJudgementsJobData,
): Promise<{
  enqueued: number
  hasMore: boolean
}> {
  const { before } = cursor
  let { target_kind: targetKind, after } = cursor
  const batchSize = getModerationReportsWorkLimit('backfill_batch_size')
  const maxBatches = getModerationReportsWorkLimit('backfill_max_batches_per_run')
  let enqueued = 0
  // oxlint-disable no-await-in-loop -- each page uses the preceding page's position after admission.
  for (let batch = 0; batch < maxBatches; batch++) {
    // no-mistakes-disable-next-line query-reached-per-item: each query reads a bounded page, and a job reads at most 20 pages.
    const page = await listMissingReportJudgementPage(targetKind, after, before, batchSize)
    if (page.entities.length > 0) {
      await enqueueBulkReportJudgements(page.entities)
      enqueued += page.entities.length
    }
    after = page.nextTargetId
    if (after !== null) continue

    const nextKind = targetKinds[targetKinds.indexOf(targetKind) + 1]
    if (nextKind === undefined) return { enqueued, hasMore: false }
    targetKind = nextKind
  }
  // oxlint-enable no-await-in-loop
  await enqueueBackfillReportJudgementsContinuation({ target_kind: targetKind, after, before })
  return { enqueued, hasMore: true }
}
