import { createWorker, processRetainedSweep } from '@data-stores/valkey-glide-mq'
import { getMinUuidv7ForDate } from '@modules/utils'
import {
  QUEUE_NAME,
  RETIRE_EVAL_RUNS_JOB,
  type EvalRetentionData,
} from '@queues/eval-retention/config'
import { evalConfig } from '@services/evals/config'
import {
  deleteRetiredEvalRunPage,
  listEvalRetentionPage,
  startEvalRunRetirement,
} from '@services/evals/retention'
import type { Job } from 'glide-mq'

const FIRST_SET = '00000000-0000-0000-0000-000000000000'

export async function processEvalRetentionSweep(
  job: Pick<Job<EvalRetentionData>, 'name' | 'data' | 'updateData' | 'moveToDelayed'>,
) {
  if (job.name !== RETIRE_EVAL_RUNS_JOB) throw new Error('Unknown eval retention job')
  await evalConfig.waitForInitialization()
  const { after = FIRST_SET, before = getMinUuidv7ForDate(new Date()), evalSetId } = job.data
  return processRetainedSweep(job, async save => {
    if (evalSetId) {
      const runId = await startEvalRunRetirement(evalSetId)
      if (runId) {
        const progress = await deleteRetiredEvalRunPage(runId)
        if (progress.attempts || progress.arms || progress.runs) return { hasMore: true }
      }
      // Another deletion may have removed the selected run. Revisit any remaining work next sweep.
      await save({ after, before })
      return { hasMore: true }
    }

    const {
      setIds: [first],
      next,
    } = await listEvalRetentionPage(after, before)
    const cursor = first ?? next
    if (!cursor) return { hasMore: false }
    await save({ after: cursor, before, ...(first ? { evalSetId: first } : {}) })
    return { hasMore: true }
  })
}

export function createEvalRetentionWorker() {
  return createWorker<EvalRetentionData>(QUEUE_NAME, processEvalRetentionSweep, {
    dedicatedCommandClient: true,
    concurrency: 1,
    globalConcurrency: 1,
  })
}
