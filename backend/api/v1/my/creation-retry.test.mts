import { describe, it, expect } from 'vitest'
import { createTestUser, setTestUserDirectMessagesAudience } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'

async function signedIn() {
  const user = await createTestUser()
  const request = createRequest()
  await request.authenticateAs(user)
  return request
}

describe('Retry a committed creation', () => {
  it.each([
    ['/api/v1/households', {}],
    ['/api/v1/lists', { name: 'Hiking' }],
    ['/api/v1/my/messages', { user_ids: [crypto.randomUUID(), crypto.randomUUID()] }],
  ] as const)('rejects a malformed key on %s', async (path, body) => {
    const request = await signedIn()
    await request.post(path).set('Idempotency-Key', 'malformed').send(body).expect(422)
  })

  it('replays the last household even at the ownership limit', async () => {
    const request = await signedIn()
    const key = crypto.randomUUID()
    const path = '/api/v1/households'
    const add = () => request.post(path).set('Idempotency-Key', key).send({}).expect(201)
    const [first, retry] = await Promise.all([add(), add()])
    expect(retry.body.household.id).toBe(first.body.household.id)
    expect((await add()).body.household.id).toBe(first.body.household.id)
    await request.post(path).set('Idempotency-Key', crypto.randomUUID()).send({}).expect(409)
    expect(
      (await request.get(path).query({ access: 'owned' }).expect(200)).body.results,
    ).toHaveLength(2)
  })
  it('keeps a renamed list and distinguishes another add from an unchanged replay', async () => {
    const request = await signedIn()
    const key = crypto.randomUUID()
    const path = '/api/v1/lists'
    const add = (token: string) =>
      request.post(path).set('Idempotency-Key', token).send({ name: 'Books' }).expect(201)
    const [first, retry] = await Promise.all([add(key), add(key)])
    const id = first.body.list.id
    expect(retry.body.list.id).toBe(id)
    await request.patch(`${path}/${id}`).send({ name: 'Reading' }).expect(200)
    expect((await add(key)).body.list).toMatchObject({ id, name: 'Reading' })
    const mismatch = await request
      .post(path)
      .set('Idempotency-Key', key)
      .send({ name: 'Different' })
      .expect(409)
    expect(mismatch.body.code).toBe('IDEMPOTENCY_KEY_REUSED')
    expect((await add(crypto.randomUUID())).body.list.id).not.toBe(id)
    expect((await request.get(path).expect(200)).body.results).toHaveLength(2)
  })
  it('creates participants once for a group and accepts a second deliberate group', async () => {
    const request = await signedIn()
    const key = crypto.randomUUID()
    const path = '/api/v1/my/messages'
    const users = await Promise.all([createTestUser(), createTestUser(), createTestUser()])
    await Promise.all(users.map(u => setTestUserDirectMessagesAudience(u.id, 'everyone')))
    const [a, b, c] = users.map(u => u.id)
    const add = (token: string, ids: string[]) =>
      request.post(path).set('Idempotency-Key', token).send({ user_ids: ids })
    const [first, retry] = await Promise.all([
      add(key, [a, b]).expect(201),
      add(key, [b, a]).expect(201),
    ])
    const id = first.body.conversation.id
    expect(retry.body.conversation.id).toBe(id)
    expect((await add(key, [a, c]).expect(409)).body.code).toBe('IDEMPOTENCY_KEY_REUSED')
    expect((await add(crypto.randomUUID(), [a, b]).expect(201)).body.conversation.id).not.toBe(id)
    expect((await request.get(path).expect(200)).body.results).toHaveLength(2)
  })
})
