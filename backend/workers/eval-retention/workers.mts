import { createWorker, processRetainedSweep } from '@data-stores/valkey-glide-mq'
import { getMinUuidv7ForDate } from '@modules/utils'
import {
  QUEUE_NAME,
  RETIRE_EVAL_RUNS_JOB,
  type EvalRetentionData,
} from '@queues/eval-retention/config'
import { evalRetentionQueue } from '@queues/eval-retention/queues'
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

    const progressed = first !== undefined && (await retireSetPage(first))
    await save({
      after: cursor,
      before,
      ...(madeProgress || progressed ? { madeProgress: true } : {}),
    })
    return { hasMore: true }
  })
}

async function retireSetPage(evalSetId: string): Promise<boolean> {
  const runId = await startEvalRunRetirement(evalSetId)
  if (!runId) return false
  const { attempts, labels, arms, runs } = await deleteRetiredEvalRunPage(runId)
  return attempts + labels + arms + runs > 0
}

export async function createEvalRetentionWorker() {
  await evalRetentionQueue.setGlobalConcurrency(1)
  return createWorker<EvalRetentionData>(QUEUE_NAME, processEvalRetentionSweep, {
    dedicatedCommandClient: true,
    concurrency: 1,
  })
}
