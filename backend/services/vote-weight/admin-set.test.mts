import { describe, it, expect } from 'vitest'
import { randomBytes } from 'node:crypto'
import {
  createTestUserDirect,
  readAllQueueJobs,
  readTestUserVoteWeightColumns,
  setTestUserExternalVoteWeightMultiplier,
} from '@voucha/test-helpers'
import { background } from '@queues/background/queues'
import { adminSetVoteWeight, adminClearVoteWeight } from './admin-set.mts'
import { recalculateUserVoteWeight } from './update.mts'

const randomUsername = () => `test-vote-weight-admin-${randomBytes(4).toString('hex')}`

async function replayJobCount(userId: string): Promise<number> {
  const jobs = await readAllQueueJobs(background)
  return jobs.filter(
    job =>
      (job.data as { userId?: string; replayElectionsOnly?: boolean }).userId === userId &&
      (job.data as { replayElectionsOnly?: boolean }).replayElectionsOnly === true,
  ).length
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

  it('queues an election replay only when the effective weight changes', async () => {
    const user = await createTestUserDirect({ username: randomUsername() })
    const userId = user!.id

    await adminSetVoteWeight(userId, userId, 1)
    expect(await replayJobCount(userId)).toBe(0)
    await adminSetVoteWeight(userId, userId, 4)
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
    await adminSetVoteWeight(userId, userId, 5.5)

    // Recalculation updates the calculated weight even while the override is set.
    await expect(recalculateUserVoteWeight(userId)).resolves.toMatchObject({
      weight: 5.5,
      changed: false,
    })
    const overridden = await readTestUserVoteWeightColumns(userId)
    const weight = overridden.vote_weight_calculated
    expect(overridden.vote_weight).toBe(5.5)
    expect(weight).not.toBe(5.5)

    await adminClearVoteWeight(userId, userId)

    expect(await readTestUserVoteWeightColumns(userId)).toMatchObject({
      vote_weight: weight,
      vote_weight_calculated: weight,
      vote_weight_override: null,
    })
    expect(await replayJobCount(userId)).toBeGreaterThanOrEqual(1)
  })

  it('is a no-op for a user without an override and queues no replay', async () => {
    const user = await createTestUserDirect({ username: randomUsername() })
    const userId = user!.id

    await expect(adminClearVoteWeight(userId, userId)).resolves.toBeUndefined()

    expect(await readTestUserVoteWeightColumns(userId)).toMatchObject({
      vote_weight: 1,
      vote_weight_override: null,
    })
    expect(await replayJobCount(userId)).toBe(0)
  })
})
