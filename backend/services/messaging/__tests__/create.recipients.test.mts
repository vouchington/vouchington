import { describe, expect, it } from 'vitest'
import { beginTransaction, createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { waitForContendingWrite } from '@voucha/test-helpers/commit-during-write'
import { touchTestConversation } from '@voucha/test-helpers/entities/conversations'
import { createConversationMessage, createGroupConversation } from '../create.mts'
import { getConversationMessages } from '../get.mts'
import { admitConversationParticipants } from '../participant-admission.mts'

describe('createConversationMessage with expected recipients', () => {
  it('rejects a send when a participant addition commits while the send waits', async () => {
    const [sender, member, other, newcomer] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const expectedRecipientIds = [member.id, other.id]
    const conversation = await createGroupConversation(sender.id, expectedRecipientIds)
    await using holder = await beginTransaction()
    await admitConversationParticipants(holder, conversation.id, [
      { userId: newcomer.id, role: 'member' },
    ])
    await touchTestConversation(holder, conversation.id)

    const send = createConversationMessage(
      sender.id,
      WEB_PROVENANCE,
      conversation.id,
      'Dinner at six',
      {
        expectedRecipientIds,
      },
    )
    const settled = Promise.allSettled([send])
    await waitForContendingWrite(holder, 'createConversationMessage', settled)
    await holder.commit()

    expect(await settled).toMatchObject([{ status: 'rejected', reason: { status: 412 } }])
    expect(await getConversationMessages(conversation.id)).toEqual([])
  })
})
