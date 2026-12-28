import { beforeEach, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestDirectConversation, createTestUser } from '@voucha/test-helpers'

describe('POST /api/v1/my/messages/:conversationId/messages with Idempotency-Key', () => {
  let request: ReturnType<typeof createRequest>
  let path: string
  let recipientId: string

  beforeEach(async () => {
    const [sender, recipient] = await Promise.all([createTestUser(), createTestUser()])
    const conversation = await createTestDirectConversation({
      user1Id: sender.id,
      user2Id: recipient.id,
    })
    recipientId = recipient.id
    path = `/api/v1/my/messages/${conversation.id}/messages`
    request = createRequest()
    await request.authenticateAs(sender)
  })

  const send = (text: string, key: string) =>
    request.post(path).set('Idempotency-Key', key).send({ text })
  const storedTexts = async () => {
    const { body } = await request.get(path).expect(200)
    return body.results.map((message: { body_text: string }) => message.body_text)
  }

  it('returns the first message for a retry and stores it once', async () => {
    const key = crypto.randomUUID()
    const first = await send('See you at 6', key).expect(201)
    const retry = await send('See you at 6', key).expect(201)

    expect(retry.body).toEqual(first.body)
    expect(await storedTexts()).toEqual(['See you at 6'])
  })

  it('rolls back a changed audience, allows confirmation and replays a committed send', async () => {
    const key = crypto.randomUUID()
    const submit = (ids: string[]) =>
      request
        .post(path)
        .set('Idempotency-Key', key)
        .send({ text: 'Private draft', expected_recipient_ids: ids })
    await submit([crypto.randomUUID()]).expect(412)
    expect(await storedTexts()).toEqual([])
    const confirmed = await submit([recipientId]).expect(201)
    const replay = await submit([]).expect(201)
    expect(replay.body).toEqual(confirmed.body)
    expect(await storedTexts()).toEqual(['Private draft'])
  })

  it('stores the same text again under a new key', async () => {
    await send('ok', crypto.randomUUID()).expect(201)
    await send('ok', crypto.randomUUID()).expect(201)

    expect(await storedTexts()).toEqual(['ok', 'ok'])
  })

  it('refuses a key that already sent another text', async () => {
    const key = crypto.randomUUID()
    await send('See you at 6', key).expect(201)
    const reused = await send('See you at 7', key).expect(409)

    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED')
    expect(await storedTexts()).toEqual(['See you at 6'])
  })

  it('refuses a key that is not a UUID', async () => {
    await send('See you at 6', 'not-a-uuid').expect(422)

    expect(await storedTexts()).toEqual([])
  })
})
