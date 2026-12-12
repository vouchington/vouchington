import { describe, it, expect, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import {
  createTestUserDirect,
  readAllQueueJobs,
  readTestUserVoteWeightColumns,
  setTestUserAdminVoteWeight,
  setTestUserExternalVoteWeightMultiplier,
} from '@voucha/test-helpers'
import { background } from '@queues/background/queues'
import { VOTE_AGGREGATION_RECALCULATE_USER_VOTE_WEIGHT_JOB } from '@queues/background/enqueues/vote-aggregation-jobs'
import { adminSetVoteWeight, adminClearVoteWeight } from './admin-set.mts'
import { recalculateUserVoteWeight } from './update.mts'

const randomUsername = () => `test-vote-weight-admin-${randomBytes(4).toString('hex')}`

async function replayJobCount(userId: string): Promise<number> {
  const jobs = await readAllQueueJobs(background)
  return jobs.filter(job => {
    const data = job.data as { userId?: string; replayElectionsOnly?: boolean }
    return data.userId === userId && data.replayElectionsOnly === true
  }).length
}
type EnqueuedJob = { name: string; data: { userId?: string; replayElectionsOnly?: boolean } }

/**
 * Runs an action and returns how many direct (non-replay) recalculation jobs it enqueued for the
 * user. The spies live only for the action, so jobs queued earlier do not count. Jobs are matched
 * by name: with workers running in process, the replay job the clear queues also runs and enqueues
 * an election fan-out job carrying the same `userId`, which is not a recalculation.
 */
async function recalculationEnqueuesDuring(userId: string, action: () => Promise<unknown>) {
  const add = vi.spyOn(background, 'add')
  const addBulk = vi.spyOn(background, 'addBulk')
  try {
    await action()
    const jobs: EnqueuedJob[] = [
      ...add.mock.calls.map(([name, data]) => ({ name, data }) as EnqueuedJob),
      ...addBulk.mock.calls.flatMap(([entries]) => entries as EnqueuedJob[]),
    ]
    return jobs.filter(
      job =>
        job.name === VOTE_AGGREGATION_RECALCULATE_USER_VOTE_WEIGHT_JOB.name &&
        job.data.userId === userId &&
        job.data.replayElectionsOnly !== true,
    ).length
  } finally {
    add.mockRestore()
    addBulk.mockRestore()
  }
}

describe('adminSetVoteWeight', () => {
  it('stores the override and leaves the calculated weight', async () => {
    const user = await createTestUserDirect({ username: randomUsername() })
    const userId = user!.id

    await adminSetVoteWeight(userId, userId, 5.5)

    expect(await readTestUserVoteWeightColumns(userId)).toMatchObject({
      vote_weight: 5.5,
      vote_weight_calculated: 1,
      vote_weight_override: 5.5,
    })
  })

  it('overwrites a previously set admin weight', async () => {
    const user = await createTestUserDirect({ username: randomUsername() })
    const userId = user!.id

    await adminSetVoteWeight(userId, userId, 3.0)
    await adminSetVoteWeight(userId, userId, 7.25)

    expect(await readTestUserVoteWeightColumns(userId)).toMatchObject({
      vote_weight: 7.25,
      vote_weight_override: 7.25,
    })
  })

  it('queues an election replay even when the effective weight is unchanged', async () => {
    const user = await createTestUserDirect({ username: randomUsername() })
    const userId = user!.id

    // 1 is the current weight, so a before/after comparison would queue nothing.
    await adminSetVoteWeight(userId, userId, 1)
    expect(await replayJobCount(userId)).toBe(1)
  })

  it('wins over the external multiplier', async () => {
    const user = await createTestUserDirect({ username: randomUsername() })
    const userId = user!.id
    await setTestUserExternalVoteWeightMultiplier(userId, 3)

    await adminSetVoteWeight(userId, userId, 2)

    expect(await readTestUserVoteWeightColumns(userId)).toMatchObject({
      vote_weight: 2,
      vote_weight_external_multiplier: 3,
    })
  })
})

describe('adminClearVoteWeight', () => {
  it('falls back to the calculated weight at once, kept current under the override', async () => {
    const user = await createTestUserDirect({ username: randomUsername() })
    const userId = user!.id
    // Set the override without the service, so the replay below can only come from the clear.
    await setTestUserAdminVoteWeight(userId, 5.5)
    expect(await replayJobCount(userId)).toBe(0)

    // Recalculation updates the calculated weight even while the override is set.
    await expect(recalculateUserVoteWeight(userId)).resolves.toMatchObject({
      weight: 5.5,
      changed: false,
    })
    const overridden = await readTestUserVoteWeightColumns(userId)
    const weight = overridden.vote_weight_calculated
    expect(overridden.vote_weight).toBe(5.5)
    expect(weight).not.toBe(5.5)

    const recalculations = await recalculationEnqueuesDuring(userId, () =>
      adminClearVoteWeight(userId, userId),
    )

    expect(await readTestUserVoteWeightColumns(userId)).toMatchObject({
      vote_weight: weight,
      vote_weight_calculated: weight,
      vote_weight_override: null,
    })
    expect(await replayJobCount(userId)).toBe(1)
    expect(recalculations).toBe(1)
  })

  it('leaves a user without an override unchanged, replays, and queues no recalculation', async () => {
    const user = await createTestUserDirect({ username: randomUsername() })
    const userId = user!.id
    const recalculations = await recalculationEnqueuesDuring(userId, () =>
      adminClearVoteWeight(userId, userId),
    )

    expect(await readTestUserVoteWeightColumns(userId)).toMatchObject({
      vote_weight: 1,
      vote_weight_override: null,
    })
    expect(await replayJobCount(userId)).toBe(1)
    expect(recalculations).toBe(0)
  })
})
