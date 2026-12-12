import { describe, it, expect, beforeAll, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  readAllQueueJobs,
  readTestUserVoteWeightColumns,
  setTestUserAdminVoteWeight,
  softDeleteUser,
} from '@voucha/test-helpers'
import { background } from '@queues/background/queues'
import type { PrivateUser } from '@services/users/types'

const URL = '/api/v1/vote-weight/external-multipliers'

async function replayJobCount(userId: string): Promise<number> {
  const jobs = await readAllQueueJobs(background)
  return jobs.filter(job => {
    const data = job.data as { userId?: string; replayElectionsOnly?: boolean }
    return data.userId === userId && data.replayElectionsOnly === true
  }).length
}

describe('PUT /api/v1/vote-weight/external-multipliers', () => {
  let admin: PrivateUser
  let regularUser: PrivateUser

  beforeAll(async () => {
    ;[admin, regularUser] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ administrator: false }),
    ])
  })

  it('requires authentication and the administrator role', async () => {
    const body = { multipliers: [{ user_id: regularUser.id, multiplier: 2 }] }
    await createRequest().put(URL).send(body).expect(401)
    const request = createRequest()
    await request.authenticateAs(regularUser)
    await request.put(URL).send(body).expect(403)
    expect(
      (await readTestUserVoteWeightColumns(regularUser.id)).vote_weight_external_multiplier,
    ).toBe(null)
  })

  it('applies a multiplier on the calculated weight, replays elections, and clears with null', async () => {
    const [a, b, c] = await Promise.all([createTestUser(), createTestUser(), createTestUser()])
    const request = createRequest()
    await request.authenticateAs(admin)

    await request
      .put(URL)
      .send({
        multipliers: [
          { user_id: a.id, multiplier: 0.5 },
          { user_id: b.id, multiplier: 10 },
          { user_id: c.id, multiplier: 0 },
        ],
      })
      .expect(204)

    expect(await readTestUserVoteWeightColumns(a.id)).toMatchObject({
      vote_weight: 0.5,
      vote_weight_calculated: 1,
      vote_weight_external_multiplier: 0.5,
    })
    expect((await readTestUserVoteWeightColumns(b.id)).vote_weight).toBe(10)
    expect((await readTestUserVoteWeightColumns(c.id)).vote_weight).toBe(0)
    expect(await replayJobCount(a.id)).toBe(1)

    await request
      .put(URL)
      .send({ multipliers: [{ user_id: a.id, multiplier: null }] })
      .expect(204)
    expect(await readTestUserVoteWeightColumns(a.id)).toMatchObject({
      vote_weight: 1,
      vote_weight_external_multiplier: null,
    })
  })

  it('queues no replay for an overridden user and replays an unchanged multiplier', async () => {
    const [same, overridden, clearedAlready] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await setTestUserAdminVoteWeight(overridden.id, 4)
    const request = createRequest()
    await request.authenticateAs(admin)

    await request
      .put(URL)
      .send({
        multipliers: [
          { user_id: same.id, multiplier: 1 },
          { user_id: overridden.id, multiplier: 3 },
          { user_id: clearedAlready.id, multiplier: null },
        ],
      })
      .expect(204)

    // An override ignores the multiplier, so it queues nothing. Any other listed user replays,
    // even one whose stored multiplier did not change (null on a null).
    expect(await replayJobCount(overridden.id)).toBe(0)
    expect(await replayJobCount(same.id)).toBe(1)
    expect(await replayJobCount(clearedAlready.id)).toBe(1)
    expect(await readTestUserVoteWeightColumns(overridden.id)).toMatchObject({
      vote_weight: 4,
      vote_weight_external_multiplier: 3,
    })
  })

  it('replays on a retry after the first enqueue failed', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(admin)
    const body = { multipliers: [{ user_id: user.id, multiplier: 0.25 }] }

    const failure = new Error('simulated replay enqueue failure')
    const add = vi.spyOn(background, 'add').mockRejectedValueOnce(failure)
    const addBulk = vi.spyOn(background, 'addBulk').mockRejectedValueOnce(failure)
    try {
      await request.put(URL).send(body).expect(500)
    } finally {
      add.mockRestore()
      addBulk.mockRestore()
    }
    // The write committed before the enqueue failed, and nothing was queued.
    expect(await readTestUserVoteWeightColumns(user.id)).toMatchObject({
      vote_weight_external_multiplier: 0.25,
    })
    expect(await replayJobCount(user.id)).toBe(0)

    // The same request finds the column already set, and still queues the replay.
    await request.put(URL).send(body).expect(204)
    expect(await replayJobCount(user.id)).toBe(1)
  })

  it('skips unknown and deleted users', async () => {
    const [kept, deleted] = await Promise.all([createTestUser(), createTestUser()])
    await softDeleteUser(deleted.id)
    const request = createRequest()
    await request.authenticateAs(admin)

    await request
      .put(URL)
      .send({
        multipliers: [
          { user_id: kept.id, multiplier: 2 },
          { user_id: deleted.id, multiplier: 2 },
          { user_id: randomUUID(), multiplier: 2 },
        ],
      })
      .expect(204)

    expect((await readTestUserVoteWeightColumns(kept.id)).vote_weight).toBe(2)
    expect((await readTestUserVoteWeightColumns(deleted.id)).vote_weight_external_multiplier).toBe(
      null,
    )
  })

  it('rejects out-of-range, malformed, duplicate, empty and oversized batches without writes', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(admin)
    const entry = (multiplier: unknown) => ({ multipliers: [{ user_id: user.id, multiplier }] })

    await request.put(URL).send(entry(10.01)).expect(422)
    await request.put(URL).send(entry(-0.1)).expect(422)
    await request.put(URL).send(entry('2')).expect(422)
    await request
      .put(URL)
      .send({ multipliers: [{ user_id: user.id }] })
      .expect(422)
    await request
      .put(URL)
      .send({ multipliers: [{ user_id: 'not-a-uuid', multiplier: 1 }] })
      .expect(422)
    await request.put(URL).send({ multipliers: [] }).expect(422)
    await request.put(URL).send({}).expect(422)
    await request
      .put(URL)
      .send({
        multipliers: [
          { user_id: user.id, multiplier: 2 },
          { user_id: user.id, multiplier: 3 },
        ],
      })
      .expect(422)
    await request
      .put(URL)
      .send({
        multipliers: [
          { user_id: user.id.toUpperCase(), multiplier: 2 },
          { user_id: user.id, multiplier: 3 },
        ],
      })
      .expect(422)
    await request
      .put(URL)
      .send({
        multipliers: Array.from({ length: 501 }, () => ({ user_id: randomUUID(), multiplier: 1 })),
      })
      .expect(422)

    expect((await readTestUserVoteWeightColumns(user.id)).vote_weight_external_multiplier).toBe(
      null,
    )
  })

  it('accepts a full batch of 500', async () => {
    const request = createRequest()
    await request.authenticateAs(admin)
    await request
      .put(URL)
      .send({
        multipliers: Array.from({ length: 500 }, () => ({ user_id: randomUUID(), multiplier: 1 })),
      })
      .expect(204)
  })
})
