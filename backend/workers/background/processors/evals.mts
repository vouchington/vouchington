import { expireEvalCases, repairEvalCaseSources } from '@services/evals/deletion'
import { processPagedDispatcher } from '@data-stores/valkey-glide-mq/paged-dispatcher'
import {
  backgroundDataHandler,
  backgroundSweepHandler,
  backgroundHandler,
} from '@queues/background/enqueues/define-handler'
import {
  EVAL_REPAIR_JOB,
  EVAL_RETENTION_JOB,
  EVAL_EXPIRY_JOB,
  EVAL_RECONCILE_JOB,
  EVAL_RUN_JOB,
} from '@queues/background/enqueues/evals-jobs'
import { enqueueEvalJobs, enqueueEvalReconciliation } from '@queues/background/enqueues/evals'
import { background } from '@queues/background/queues'
import { listDueEvalJobs } from '@services/evals/job-store'
import { processEvalJob } from '@services/eval-runner'

import { processEvalRetentionSweep } from './eval-retention.mts'

export const evalHandlers = [
  backgroundHandler(EVAL_RETENTION_JOB, processEvalRetentionSweep),
  backgroundSweepHandler(EVAL_EXPIRY_JOB, () => expireEvalCases()),
  backgroundSweepHandler(EVAL_REPAIR_JOB, () => repairEvalCaseSources()),
  backgroundDataHandler(EVAL_RUN_JOB, data => processEvalJob(data.evalJobId)),
  backgroundHandler(EVAL_RECONCILE_JOB, job =>
    processPagedDispatcher(job, {
      dispatcher: 'evals',
      cursorKey: 'id',
      target: background,
      targetName: 'background',
      // One page per tick. Processing advances each due time or removes the request.
      readAndDispatch: async pageSize => {
        const ids = await listDueEvalJobs(pageSize)
        if (ids.length) await enqueueEvalJobs(ids)
        return { result: { selected: ids.length, hasMore: ids.length === pageSize } }
      },
      enqueueNext: enqueueEvalReconciliation,
    }),
  ),
]
