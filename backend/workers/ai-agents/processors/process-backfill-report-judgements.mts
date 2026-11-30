import { getMinUuidv7ForDate } from '@modules/utils'
import { enqueueBulkReportJudgements } from '@queues/ai-agents/enqueues/report-judgement'
import {
  advanceJudgementBackfillCursor,
  judgementBackfillTargetKinds,
  readJudgementBackfillCursor,
  type JudgementBackfillCursor,
} from '@services/moderation-reports/judgement-backfill-cursor'
import { listMissingReportJudgementPage } from '@services/moderation-reports/judgement-backfill-page'
import { getModerationReportsWorkLimit } from '@services/moderation-reports/work-limits'

function nextCheckpoint(
  current: JudgementBackfillCursor,
  nextTargetId: string | null,
  upperBound: string,
): JudgementBackfillCursor {
  const nextKind =
    judgementBackfillTargetKinds[judgementBackfillTargetKinds.indexOf(current.target_kind) + 1]
  return {
    target_kind: nextTargetId ? current.target_kind : (nextKind ?? 'post'),
    cursor_target_id: nextTargetId,
    sweep_upper_bound_id: upperBound,
    is_sweep_complete: nextTargetId === null && nextKind === undefined,
  }
}

export async function processBackfillReportJudgements(): Promise<{
  enqueued: number
  hasMore: boolean
}> {
  let cursor = await readJudgementBackfillCursor()
  const before = cursor.is_sweep_complete
    ? getMinUuidv7ForDate(new Date())
    : cursor.sweep_upper_bound_id!
  // A new pass must have a different bound so an old checkpoint cannot match after wraparound.
  if (
    cursor.is_sweep_complete &&
    cursor.sweep_upper_bound_id &&
    before <= cursor.sweep_upper_bound_id
  ) {
    return { enqueued: 0, hasMore: false }
  }
  const batchSize = getModerationReportsWorkLimit('backfill_batch_size')
  const maxBatches = getModerationReportsWorkLimit('backfill_max_batches_per_run')
  let enqueued = 0
  for (let batch = 0; batch < maxBatches; batch++) {
    // oxlint-disable-next-line no-await-in-loop -- each batch starts from the saved checkpoint.
    const page = await listMissingReportJudgementPage(
      cursor.target_kind,
      cursor.cursor_target_id,
      before,
      batchSize,
    )
    if (page.entities.length > 0) {
      // oxlint-disable-next-line no-await-in-loop -- admission must succeed before progress is saved.
      await enqueueBulkReportJudgements(page.entities)
      enqueued += page.entities.length
    }
    const next = nextCheckpoint(cursor, page.nextTargetId, before)
    // oxlint-disable-next-line no-await-in-loop -- a competing invocation can advance first.
    if (!(await advanceJudgementBackfillCursor(cursor, next))) return { enqueued, hasMore: true }
    if (next.is_sweep_complete) return { enqueued, hasMore: false }
    cursor = next
  }
  return { enqueued, hasMore: true }
}
