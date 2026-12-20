import { processRetainedSweep } from '@data-stores/valkey-glide-mq'
import { getMinUuidv7ForDate } from '@modules/utils'
import type { EvalRetentionData } from '@queues/background/enqueues/evals-jobs'
import { evalConfig } from '@services/evals/config'
import { listEvalRetentionPage, retireEvalSetPage } from '@services/evals/retention'
import type { Job } from 'glide-mq'

const FIRST_SET = '00000000-0000-0000-0000-000000000000'

export async function processEvalRetentionSweep(
  job: Pick<Job<EvalRetentionData>, 'data' | 'updateData' | 'moveToDelayed'>,
) {
  await evalConfig.waitForInitialization()
  const { after = FIRST_SET, before = getMinUuidv7ForDate(new Date()), madeProgress } = job.data
  return processRetainedSweep(job, async save => {
    const {
      setIds: [first],
      next,
    } = await listEvalRetentionPage(after, before)
    const cursor = first ?? next
    if (!cursor) {
      // Start another traversal only after a productive pass. Its fresh bound includes new sets.
      if (madeProgress) await save({})
      return { hasMore: madeProgress === true }
    }

    const progressed = first !== undefined && (await retireEvalSetPage(first))
    await save({
      after: cursor,
      before,
      ...(madeProgress || progressed ? { madeProgress: true } : {}),
    })
    return { hasMore: true }
  })
}
