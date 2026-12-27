import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { ENTITY_LISTENERS_CONVERSATION_MESSAGE_CREATED_JOB } from '@queues/background/enqueues/entity-listeners-jobs'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import { createConversationMessage, findOrCreateDirectConversation } from '../create.mts'
import { getConversationMessages } from '../get.mts'

async function openConversation() {
  const sender = await createTestUser()
  const recipient = await createTestUser()
  const conversation = await findOrCreateDirectConversation(sender.id, recipient.id)
  return { sender, recipient, conversation }
}

describe('createConversationMessage with an idempotency key', () => {
  it('stores one message and notifies once when the same send arrives twice at once', async () => {
    const { sender, conversation } = await openConversation()
    const idempotencyKey = randomUUID()
    const add = vi.spyOn(backgroundQueue, 'add')
    const send = () =>
      createConversationMessage(sender.id, WEB_PROVENANCE, conversation.id, 'See you at 6', {
        idempotencyKey,
      })
    try {
      const [first, second] = await Promise.all([send(), send()])
      const third = await send()

      expect(second).toEqual(first)
      expect(third).toEqual(first)
      expect((await getConversationMessages(conversation.id)).map(message => message.id)).toEqual([
        first.id,
      ])
      const notifications = add.mock.calls.filter(
        ([name, data]) =>
          name === ENTITY_LISTENERS_CONVERSATION_MESSAGE_CREATED_JOB.name &&
          (data as { conversationId?: string }).conversationId === conversation.id,
      )
      expect(notifications).toHaveLength(1)
    } finally {
      add.mockRestore()
    }
  })

  it('keeps the key separate for each sender', async () => {
    const { sender, recipient, conversation } = await openConversation()
    const idempotencyKey = randomUUID()
    const fromSender = await createConversationMessage(
      sender.id,
      WEB_PROVENANCE,
      conversation.id,
      'ok',
      { idempotencyKey },
    )
    const fromRecipient = await createConversationMessage(
      recipient.id,
      WEB_PROVENANCE,
      conversation.id,
      'ok',
      { idempotencyKey },
    )

    expect(fromRecipient.id).not.toBe(fromSender.id)
    expect(fromRecipient.created_by_id).toBe(recipient.id)
  })
})
