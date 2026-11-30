import {
  advanceJudgementBackfillCursor,
  readJudgementBackfillCursor,
} from '../services/moderation-reports/judgement-backfill-cursor.mts'
import { v7 as uuidv7 } from 'uuid'
import { insertTestModerationReport } from './entities/moderation-reports.mts'
import { deleteTestPost, insertTestPost } from './entities/posts.mts'
import { createTestUser } from './entities/users.mts'

export async function withTestJudgementBackfillRun(
  exercise: (postIds: readonly string[], reportIds: readonly string[]) => Promise<void>,
): Promise<void> {
  const [author, reporter] = await Promise.all([createTestUser(), createTestUser()])
  const prefix = uuidv7({ msecs: Date.UTC(2020, 1, 2) }).slice(0, -8)
  const start = `${prefix}00000000`
  const end = `${prefix}00000005`
  const ids = [1, 2, 3, 4].map(index => prefix + index.toString(16).padStart(8, '0'))
  const original = await readJudgementBackfillCursor()
  if (
    !(await advanceJudgementBackfillCursor(original, {
      target_kind: 'post',
      cursor_target_id: start,
      sweep_upper_bound_id: end,
      is_sweep_complete: false,
    }))
  ) {
    throw new Error('Could not position the judgement backfill fixture')
  }

  await using cleanup = new AsyncDisposableStack()
  cleanup.defer(async () => {
    const current = await readJudgementBackfillCursor()
    if (
      current.sweep_upper_bound_id !== end ||
      !(await advanceJudgementBackfillCursor(current, original))
    ) {
      throw new Error('The judgement backfill fixture lost its checkpoint')
    }
  })

  const reportIds: string[] = []
  for (const id of ids) {
    const postId = await insertTestPost({
      id,
      slug: `judgement-backfill-${id}`,
      createdById: author.id,
      title: 'Judgement backfill fixture',
      markdown: 'Body',
    })
    cleanup.defer(() => deleteTestPost(postId))
    const reportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: postId,
    })
    reportIds.push(reportId)
  }
  await exercise(ids, reportIds)
}
