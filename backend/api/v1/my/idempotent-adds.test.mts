import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCard,
  insertTestRewardsProgramStatus,
  insertTestSpendingCategory,
} from '@voucha/test-helpers'
import { createHousehold } from '@services/individuals-households'

const lists = [
  {
    path: '/api/v1/my/spending-categories',
    responseKey: 'spending_category',
    insertTopic: insertTestSpendingCategory,
    toBody: (topicId: string) => ({
      spending_category_topic_id: topicId,
      amount: { amount: 5_000, currency: 'usd' },
    }),
  },
  {
    path: '/api/v1/my/cards',
    responseKey: 'card',
    insertTopic: insertTestCard,
    toBody: (topicId: string) => ({ card_topic_id: topicId }),
  },
  {
    path: '/api/v1/my/rewards-program-statuses',
    responseKey: 'rewards_program_status',
    insertTopic: insertTestRewardsProgramStatus,
    toBody: (topicId: string) => ({ rewards_program_status_topic_id: topicId }),
  },
]

describe.each(lists)('repeated POST $path', ({ path, responseKey, insertTopic, toBody }) => {
  it('stores concurrent and later requests with one key once, and a new key again', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user)
    const body = toBody(await insertTopic({ createdById: user.id }))
    const key = crypto.randomUUID()
    const add = (idempotencyKey: string) =>
      request.post(path).set('Idempotency-Key', idempotencyKey).send(body).expect(201)

    const concurrent = await Promise.all([add(key), add(key)])
    const later = await add(key)
    expect(new Set([...concurrent, later].map(added => added.body[responseKey].id)).size).toBe(1)

    await add(crypto.randomUUID())
    const page = await request.get(path).expect(200)
    expect(page.body.results).toHaveLength(2)
  })

  it('recognizes a repeated topic id sent in uppercase', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user)
    const body = toBody((await insertTopic({ createdById: user.id })).toUpperCase())
    const key = crypto.randomUUID()
    const add = () => request.post(path).set('Idempotency-Key', key).send(body).expect(201)

    const first = await add()
    const second = await add()
    expect(second.body[responseKey].id).toBe(first.body[responseKey].id)
  })

  it('refuses a key already used for another topic', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user)
    const key = crypto.randomUUID()
    const add = async () =>
      request
        .post(path)
        .set('Idempotency-Key', key)
        .send(toBody(await insertTopic({ createdById: user.id })))

    expect((await add()).status).toBe(201)
    const reused = await add()
    expect(reused.status).toBe(409)
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED')
    const page = await request.get(path).expect(200)
    expect(page.body.results).toHaveLength(1)
  })

  it('keeps the same key of two people apart', async () => {
    const key = crypto.randomUUID()
    const topicId = await insertTopic({ createdById: (await createTestUser()).id })
    const ids: string[] = []
    for (const user of [await createTestUser(), await createTestUser()]) {
      const request = createRequest()
      await request.authenticateAs(user)
      const added = await request
        .post(path)
        .set('Idempotency-Key', key)
        .send(toBody(topicId))
        .expect(201)
      ids.push(added.body[responseKey].id)
    }
    expect(ids[1]).not.toBe(ids[0])
  })
})

describe('repeated POST /api/v1/my/spending-categories for a household', () => {
  it('stores a repeated household spending entry once', async () => {
    const owner = await createTestUser()
    const household = await createHousehold(owner)
    const request = createRequest()
    await request.authenticateAs(owner)
    const topicId = await insertTestSpendingCategory({ createdById: owner.id })
    const key = crypto.randomUUID()
    const add = () =>
      request
        .post('/api/v1/my/spending-categories')
        .set('Idempotency-Key', key)
        .send({
          spending_category_topic_id: topicId,
          amount: { amount: 5_000, currency: 'usd' },
          household_id: household.id,
        })
        .expect(201)

    const first = await add()
    const second = await add()
    expect(second.body.spending_category).toEqual(first.body.spending_category)
    const page = await request.get('/api/v1/my/spending-categories').expect(200)
    expect(page.body.results).toHaveLength(1)
  })
})
