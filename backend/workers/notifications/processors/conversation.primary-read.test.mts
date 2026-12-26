import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestDirectConversation, createTestUser } from '@voucha/test-helpers'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { processConversationMessageNotification } from './conversation.mts'

describe('processConversationMessageNotification', () => {
  it.each(['conversation', 'participants'])(
    'reads the %s of a new message on the primary, so lag cannot drop its notification',
    async part => {
      const [sender, recipient] = await Promise.all([createTestUser(), createTestUser()])
      const conversation = await createTestDirectConversation({
        user1Id: sender.id,
        user2Id: recipient.id,
      })
      const { pools } = await observeTestPostgresQueryPools(
        `/* getConversationNotificationContext:${part} */`,
        () =>
          processConversationMessageNotification({
            conversationId: conversation.id,
            senderId: sender.id,
            messageId: randomUUID(),
          }),
      )
      expect(pools).toEqual(['write'])
    },
  )
})
