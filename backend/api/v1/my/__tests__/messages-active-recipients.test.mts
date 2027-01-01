import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestGroupConversation, createTestUser, softDeleteUser } from '@voucha/test-helpers'

describe('direct message recipients after account deletion', () => {
  it('preserves history but refuses a new message to an empty conversation', async () => {
    const owner = await createTestUser()
    const other = await createTestUser()
    const { id } = await createTestGroupConversation({
      createdById: owner.id,
      memberUserIds: [other.id],
    })
    const path = `/api/v1/my/messages/${id}`
    const request = createRequest()
    await request.authenticateAs(owner)
    const send = (text: string) =>
      request.post(`${path}/messages`).send({ text, expected_recipient_ids: [other.id] })
    await send('Earlier message').expect(201)
    await softDeleteUser(other.id)
    await send('Unsent text').expect(403)
    const history = await request.get(`${path}/messages`).expect(200)
    expect(history.body.results).toEqual([
      expect.objectContaining({ body_text: 'Earlier message' }),
    ])
    const roster = await request.get(`${path}/participants`).expect(200)
    expect(roster.body.results).toEqual([expect.objectContaining({ user_id: owner.id })])
    const inbox = await request.get('/api/v1/my/messages').expect(200)
    expect(inbox.body.results).toEqual([expect.objectContaining({ id, participant_usernames: [] })])
  })

  it('requires confirmation of the remaining unnamed recipient and delivers once', async () => {
    const owner = await createTestUser()
    const other = await createTestUser()
    const unnamed = await createTestUser({ noUsername: true })
    const { id } = await createTestGroupConversation({
      createdById: owner.id,
      memberUserIds: [other.id, unnamed.id],
    })
    const path = `/api/v1/my/messages/${id}/messages`
    const request = createRequest()
    await request.authenticateAs(owner)
    await softDeleteUser(other.id)
    const submit = (ids: string[]) =>
      request.post(path).send({ text: 'Confirmed message', expected_recipient_ids: ids })
    await submit([other.id, unnamed.id]).expect(412)
    await submit([unnamed.id]).expect(201)
    const recipient = createRequest()
    await recipient.authenticateAs(unnamed)
    const history = await recipient.get(path).expect(200)
    expect(history.body.results).toEqual([
      expect.objectContaining({ body_text: 'Confirmed message' }),
    ])
  })
})
