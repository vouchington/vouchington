import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { waitForContendingWrite } from '@voucha/test-helpers/commit-during-write'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { ENTITY_LISTENERS_CONVERSATION_MESSAGE_CREATED_JOB } from '@queues/background/enqueues/entity-listeners-jobs'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import { createConversationMessage, findOrCreateDirectConversation } from '../create.mts'
import { getConversationMessages, getMyDirectConversations } from '../get.mts'
import { removeConversationParticipant } from '../participants.mts'

async function openConversation() {
  const sender = await createTestUser()
  const recipient = await createTestUser()
  const conversation = await findOrCreateDirectConversation(sender.id, recipient.id)
  return { sender, recipient, conversation }
}

describe('createConversationMessage with an idempotency key', () => {
  it('stores and notifies once for overlapping sends and preserves order on a later retry', async () => {
    const { sender, conversation } = await openConversation()
    const idempotencyKey = randomUUID()
    const add = vi.spyOn(backgroundQueue, 'add')
    const send = (query?: TransactionQuery) =>
      createConversationMessage(sender.id, WEB_PROVENANCE, conversation.id, 'See you at 6', {
        query,
        idempotencyKey,
      })
    try {
      await using holder = await beginTransaction()
      const first = await send(holder)
      const contender = send()
      await waitForContendingWrite(holder, 'createConversationMessage', contender)
      await holder.commit()
      const second = await contender
      const [sorted] = await getMyDirectConversations(sender.id)
      const third = await send()

      expect(second).toEqual(first)
      expect(third).toEqual(first)
      expect((await getConversationMessages(conversation.id)).map(message => message.id)).toEqual([
        first.id,
      ])
      expect(await getMyDirectConversations(sender.id)).toEqual([sorted])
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

  it('refuses a resend from someone removed since the first send', async () => {
    const { sender, recipient, conversation } = await openConversation()
    const idempotencyKey = randomUUID()
    const send = () =>
      createConversationMessage(recipient.id, WEB_PROVENANCE, conversation.id, 'Bye', {
        idempotencyKey,
      })
    await send()
    await removeConversationParticipant(sender.id, conversation.id, recipient.id)

    await expect(send()).rejects.toMatchObject({ status: 403 })
  })
})
