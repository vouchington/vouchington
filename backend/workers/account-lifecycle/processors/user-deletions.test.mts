import {
  createUserDeletionSweepNeighbor,
  readUserDeletionSweepNeighbor,
} from '@voucha/test-helpers/services/user-deletions/user-deletion-sweep-neighbor'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createUserDeletionRequest } from '@services/user-deletions'
import { background } from '@queues/background/queues'
import { createTestUser } from '@voucha/test-helpers'
import {
  answerPostgresWritesForTest,
  rejectNextPostgresTransactionForTest,
  rejectPostgresWriteForTest,
  runBeforePostgresStatementForTest,
} from '@voucha/test-helpers/injected-failures'
import {
  getUserDeletionRequestForTest,
  makeUserDeletionRecoverableForTest,
} from '@voucha/test-helpers/services/user-deletions/user-deletion-lifecycle'
import {
  ACCOUNT_LIFECYCLE_RECOVER_DELETIONS_JOB,
  ACCOUNT_LIFECYCLE_SWEEP_DELETED_USER_BALLOTS_JOB,
  ACCOUNT_LIFECYCLE_USER_DELETION_JOB,
} from '@queues/background/enqueues/account-lifecycle-jobs'
import { processUserDeletionJob } from './user-deletion-job.mts'
import { recoverUserDeletions } from './user-deletions.mts'

describe('user-deletions processor', () => {
  it('routes a fenced process job to one deletion batch and enqueues its successor attempt', async () => {
    const user = await createTestUser()
    const request = await createUserDeletionRequest(user.id, user.id)

    await processUserDeletionJob(deletionJob(request))

    const advanced = await getUserDeletionRequestForTest(request.id)
    expect(advanced?.processingAttempts).toBe(1)
    expect(advanced?.currentPhase).toBe('votes')
    expect(advanced?.processingAttemptId).not.toBe(request.processingAttemptId)
    const successor = await background.getJob(
      `user-deletion__${request.id}__${advanced?.processingAttemptId}`,
    )
    expect(successor?.data).toEqual({
      requestId: request.id,
      processingAttemptId: advanced?.processingAttemptId,
    })
  })

  it('rotates the processing attempt when the failed job attempt is final', async () => {
    const { request, released } = await failFirstTransaction(2)
    expect(released?.processingAttemptId).not.toBe(request.processingAttemptId)
  })

  it('keeps the processing attempt when the failed job attempt is not final', async () => {
    const { request, released } = await failFirstTransaction(0)
    expect(released?.processingAttemptId).toBe(request.processingAttemptId)
  })

  it('treats a missing attempt limit as a final attempt', async () => {
    const { request, released } = await failFirstTransaction(0, { withoutAttemptLimit: true })
    expect(released?.processingAttemptId).not.toBe(request.processingAttemptId)
  })

  it.each([
    [
      'request ID',
      (request: DeletionAttempt) => ({ processingAttemptId: request.processingAttemptId }),
    ],
    ['processing attempt ID', (request: DeletionAttempt) => ({ requestId: request.id })],
  ])('leaves a process job missing its %s for recovery', async (_missingFence, dataFor) => {
    const user = await createTestUser()
    const request = await createUserDeletionRequest(user.id, user.id)

    await processUserDeletionJob(job(ACCOUNT_LIFECYCLE_USER_DELETION_JOB.name, dataFor(request)))

    const untouched = await getUserDeletionRequestForTest(request.id)
    expect(untouched?.processingAttempts).toBe(0)
    expect(untouched?.processingAttemptId).toBe(request.processingAttemptId)
  })

  it('routes a recovery job to the recovery sweep', async () => {
    onTestFinished(
      rejectPostgresWriteForTest(
        'claimRecoverableUserDeletions',
        new Error('recovery sweep reached'),
      ),
    )

    await expect(
      processUserDeletionJob(job(ACCOUNT_LIFECYCLE_RECOVER_DELETIONS_JOB.name)),
    ).rejects.toThrow('recovery sweep reached')
  })

  it('does not run the deleted-user ballot sweep when recovery succeeds', async () => {
    onTestFinished(answerPostgresWritesForTest('claimRecoverableUserDeletions', [[]]))
    onTestFinished(
      runBeforePostgresStatementForTest('readDeletedUserBallotSweepPosition', async () => {
        throw new Error('ballot sweep should not run during recovery')
      }),
    )

    await expect(
      processUserDeletionJob(job(ACCOUNT_LIFECYCLE_RECOVER_DELETIONS_JOB.name)),
    ).resolves.toBeUndefined()
  })

  it('routes a ballot sweep job to the deleted-user ballot sweep without running recovery', async () => {
    onTestFinished(
      rejectPostgresWriteForTest(
        'claimRecoverableUserDeletions',
        new Error('recovery sweep should not run during ballot sweep'),
      ),
    )
    onTestFinished(
      runBeforePostgresStatementForTest('readDeletedUserBallotSweepPosition', async () => {
        throw new Error('ballot sweep reached')
      }),
    )

    await expect(
      processUserDeletionJob(job(ACCOUNT_LIFECYCLE_SWEEP_DELETED_USER_BALLOTS_JOB.name)),
    ).rejects.toThrow('ballot sweep reached')
  })

  it('recovers bounded owned pages and leaves an eligible neighbor unchanged', async () => {
    const neighbor = await createUserDeletionSweepNeighbor()
    const user = await createTestUser()
    const request = await createUserDeletionRequest(user.id, user.id)
    await makeUserDeletionRecoverableForTest(request.id, 'unstarted')

    const otherUser = await createTestUser()
    const other = await createUserDeletionRequest(otherUser.id, otherUser.id)
    await makeUserDeletionRecoverableForTest(other.id, 'unstarted')

    await expect(recoverUserDeletions([request.id, other.id], 1)).resolves.toEqual({ enqueued: 1 })

    const queued = await background.getJob(
      `user-deletion__${request.id}__${request.processingAttemptId}`,
    )
    expect(queued?.data).toEqual({
      requestId: request.id,
      processingAttemptId: request.processingAttemptId,
    })
    expect(
      await background.getJob(`user-deletion__${other.id}__${other.processingAttemptId}`),
    ).toBeNull()
    await expect(recoverUserDeletions([request.id, other.id], 1)).resolves.toEqual({ enqueued: 1 })
    const next = await background.getJob(`user-deletion__${other.id}__${other.processingAttemptId}`)
    expect(next?.data).toEqual({
      requestId: other.id,
      processingAttemptId: other.processingAttemptId,
    })
    await expect(recoverUserDeletions([request.id, other.id], 1)).resolves.toEqual({ enqueued: 0 })
    expect(await readUserDeletionSweepNeighbor(neighbor.id)).toEqual(neighbor.before)
  })

  it('rejects unknown job names', async () => {
    await expect(processUserDeletionJob(job('unknown'))).rejects.toThrow(
      'Unknown job name: unknown',
    )
  })
})

type DeletionAttempt = { id: string; processingAttemptId: string }

function job(
  name: string,
  data: Record<string, unknown> = {},
  attemptsMade = 0,
  attempts = 3,
): Parameters<typeof processUserDeletionJob>[0] {
  return { name, data, attemptsMade, opts: { attempts } } as unknown as Parameters<
    typeof processUserDeletionJob
  >[0]
}

function deletionJob(
  request: DeletionAttempt,
  attemptsMade = 0,
): Parameters<typeof processUserDeletionJob>[0] {
  return job(
    ACCOUNT_LIFECYCLE_USER_DELETION_JOB.name,
    { requestId: request.id, processingAttemptId: request.processingAttemptId },
    attemptsMade,
  )
}

async function failFirstTransaction(
  attemptsMade: number,
  options: { withoutAttemptLimit?: boolean } = {},
) {
  const user = await createTestUser()
  const request = await createUserDeletionRequest(user.id, user.id)
  onTestFinished(rejectNextPostgresTransactionForTest(new Error('provider unavailable')))
  const queued = deletionJob(request, attemptsMade)
  if (options.withoutAttemptLimit) delete queued.opts.attempts

  await expect(processUserDeletionJob(queued)).rejects.toThrow('provider unavailable')

  return { request, released: await getUserDeletionRequestForTest(request.id) }
}
