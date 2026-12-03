import { BACKGROUND_QUEUE_NAME, PRIORITY_DISPATCH } from '@queues/background/config'
import {
  ACCOUNT_LIFECYCLE_RECOVER_DELETIONS_JOB,
  ACCOUNT_LIFECYCLE_SWEEP_DELETED_USER_BALLOTS_JOB,
} from '@queues/background/enqueues/account-lifecycle-jobs'
import { describe, expect, it } from 'vitest'
import {
  DELETED_USER_BALLOT_SWEEP_INTERVAL_MS,
  USER_DELETIONS_RECOVERY_INTERVAL_MS,
} from '../config.mts'
import { scheduledJobManifest } from './schedules.mts'

describe('account-lifecycle schedules', () => {
  it('schedules deletion recovery and deleted-user ballot sweep as separate background jobs', () => {
    expect(scheduledJobManifest.queueName).toBe(BACKGROUND_QUEUE_NAME)

    const recovery = scheduledJobManifest.jobs.find(
      job => job.schedulerId === 'userDeletionRecovery',
    )
    const ballotSweep = scheduledJobManifest.jobs.find(
      job => job.schedulerId === 'deletedUserBallotSweep',
    )

    expect(recovery).toMatchObject({
      schedulerId: 'userDeletionRecovery',
      repeat: { every: USER_DELETIONS_RECOVERY_INTERVAL_MS },
      template: {
        name: ACCOUNT_LIFECYCLE_RECOVER_DELETIONS_JOB.name,
        data: {},
        opts: {
          priority: PRIORITY_DISPATCH,
          ordering: { key: 'account-lifecycle', concurrency: 2 },
        },
      },
      operatorSurfaces: [{ kind: 'backfill', backfillId: 'user-deletion-recovery' }],
    })

    expect(ballotSweep).toMatchObject({
      schedulerId: 'deletedUserBallotSweep',
      repeat: { every: DELETED_USER_BALLOT_SWEEP_INTERVAL_MS },
      template: {
        name: ACCOUNT_LIFECYCLE_SWEEP_DELETED_USER_BALLOTS_JOB.name,
        data: {},
        opts: {
          priority: PRIORITY_DISPATCH,
          ordering: { key: 'account-lifecycle', concurrency: 2 },
        },
      },
      operatorSurfaces: [{ kind: 'backfill', backfillId: 'deleted-user-ballot-sweep' }],
    })

    expect(ballotSweep?.template.opts).not.toHaveProperty('deduplication')
  })
})
