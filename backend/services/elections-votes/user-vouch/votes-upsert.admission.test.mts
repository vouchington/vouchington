import { describe, expect, it, vi } from 'vitest'
import { VOTE_AGGREGATION_UPDATE_ELECTION_JOB } from '@queues/background/enqueues/vote-aggregation-jobs'
import { background } from '@queues/background/queues'
import {
  createTestUser,
  getEntityRelation,
  getFollowExists,
  insertTestLocalFollow,
} from '@voucha/test-helpers'
import { holdQueueBulkAdmissions } from '@voucha/test-helpers/queue-admission-hold'
import { removeEnqueuedJobs } from '@voucha/test-helpers/queue-jobs'
import { sentryCaptureExceptionMock } from '@voucha/test-helpers/vitest.setup.sentry-mock'
import { getUserVouchElectionVote } from './votes-get.mts'
import { upsertUserVouchElectionVotes } from './votes-upsert.mts'

describe('user-vouch vote admission', () => {
  it('waits for the stats admission after committing the disavow', async () => {
    const voter = await createTestUser()
    const target = await createTestUser()
    await insertTestLocalFollow(voter.id, target.id)
    const jobName = VOTE_AGGREGATION_UPDATE_ELECTION_JOB.name
    const {
      holds: [hold],
      restore,
    } = holdQueueBulkAdmissions(background, [
      {
        jobName,
        matchesData: data =>
          typeof data === 'object' &&
          data !== null &&
          'electionId' in data &&
          data.electionId === target.id &&
          'orderingKey' in data &&
          data.orderingKey === 'user_vouch',
      },
    ])
    if (!hold) throw new Error('Expected one admission hold')
    let entered = false
    void hold.entered.then(() => {
      entered = true
    })
    let settled = false
    let operation: ReturnType<typeof upsertUserVouchElectionVotes> | undefined
    try {
      operation = upsertUserVouchElectionVotes(voter.id, [
        { entityId: target.id, score: -2 },
      ]).finally(() => {
        settled = true
      })
      await hold.entered
      expect(await getUserVouchElectionVote(voter.id, target.id)).toMatchObject({
        entity_id: target.id,
        choice: 'disavow',
      })
      expect(await getFollowExists(voter.id, target.id)).toBe(false)
      expect(
        await getEntityRelation('relation__user__mute__user', voter.id, target.id),
      ).toHaveLength(1)
      expect(settled).toBe(false)

      hold.release()
      const [votes, statsJobs] = await Promise.all([operation, hold.admitted])
      expect(votes).toEqual([expect.objectContaining({ entity_id: target.id, score: -2 })])
      expect(statsJobs).toEqual([
        expect.objectContaining({
          name: jobName,
          data: { electionId: target.id, orderingKey: 'user_vouch' },
        }),
      ])
    } finally {
      hold.release()
      try {
        await operation?.catch(() => undefined)
        if (entered) await removeEnqueuedJobs([hold.admitted.catch(() => [])], jobName)
      } finally {
        restore()
      }
    }
  })

  it('returns a committed ballot and reports a failed stats admission once', async () => {
    const voter = await createTestUser()
    const target = await createTestUser()
    const admissionError = new Error('Injected user-vouch stats admission failure')
    const originalAddBulk = background.addBulk
    const reportsBefore = sentryCaptureExceptionMock.mock.calls.length
    let matchingAdmissions = 0
    const addBulkSpy = vi.spyOn(background, 'addBulk').mockImplementation(jobs => {
      if (
        jobs.some(
          job =>
            job.name === VOTE_AGGREGATION_UPDATE_ELECTION_JOB.name &&
            typeof job.data === 'object' &&
            job.data !== null &&
            'electionId' in job.data &&
            job.data.electionId === target.id &&
            'orderingKey' in job.data &&
            job.data.orderingKey === 'user_vouch',
        )
      ) {
        matchingAdmissions += 1
        return Promise.reject(admissionError)
      }
      return originalAddBulk.call(background, jobs)
    })

    try {
      const votes = await upsertUserVouchElectionVotes(voter.id, [
        { entityId: target.id, score: 1 },
      ])
      expect(votes).toEqual([expect.objectContaining({ entity_id: target.id, score: 1 })])
      await expect(getUserVouchElectionVote(voter.id, target.id)).resolves.toMatchObject({
        entity_id: target.id,
        user_id: voter.id,
        choice: 'like',
      })
      expect(matchingAdmissions).toBe(1)
      expect(
        sentryCaptureExceptionMock.mock.calls
          .slice(reportsBefore)
          .filter(([reportedError]) => reportedError === admissionError),
      ).toHaveLength(1)
    } finally {
      addBulkSpy.mockRestore()
    }
  })
})
