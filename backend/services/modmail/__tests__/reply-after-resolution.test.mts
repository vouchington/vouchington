import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestUser,
  getTestConversationParticipants,
  insertTestCommunity,
  insertTestCommunityMember,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { getConversationMessages } from '@services/messaging/get'
import { loadModmailReplyAccess, replyToModmailThread } from '../member-actions.mts'
import { openModmailThread, resolveModmailThread } from '../threads.mts'

async function openThread() {
  const owner = await createTestUser()
  const subject = await createTestUser()
  const community = await insertTestCommunity({ createdById: owner.id })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  await insertTestCommunityMember({ communityId: community.id, userId: subject.id, role: 'member' })
  const thread = await openModmailThread(subject.id, community.id, subject.id)
  return { owner, subject, community, thread }
}

describe('modmail reply after resolution', () => {
  it('rejects a member reply when the thread resolved after access was loaded', async () => {
    const { owner, subject, community, thread } = await openThread()
    const access = await loadModmailReplyAccess(subject, community.id, thread.id)
    await resolveModmailThread(thread.id, owner.id)
    await expect(
      replyToModmailThread(subject, access, WEB_PROVENANCE, 'Member reply after resolve'),
    ).rejects.toMatchObject({ status: 409 })
    expect(await getConversationMessages(thread.id)).toEqual([])
  })

  it.each(['member', 'moderator'])(
    'returns the saved %s reply after resolution and refuses a new one',
    async role => {
      const { owner, subject, community, thread } = await openThread()
      const sender = role === 'moderator' ? owner : subject
      const access = await loadModmailReplyAccess(sender, community.id, thread.id)
      const reply = (idempotencyKey: string) =>
        replyToModmailThread(sender, access, WEB_PROVENANCE, 'Reply', { idempotencyKey })
      const key = randomUUID()
      const sent = await reply(key)
      await resolveModmailThread(thread.id, owner.id)

      expect(await reply(key)).toEqual(sent)
      await expect(reply(randomUUID())).rejects.toMatchObject({ status: 409 })
      expect((await getConversationMessages(thread.id)).map(message => message.id)).toEqual([
        sent.id,
      ])
    },
  )

  it('rolls back first moderator admission if resolution wins just before insertion', async () => {
    const { owner, subject, community, thread } = await openThread()
    const access = await loadModmailReplyAccess(owner, community.id, thread.id)
    onTestFinished(
      runBeforePostgresStatementForTest('/* createConversationMessage */', async () => {
        await resolveModmailThread(thread.id, owner.id)
      }),
    )
    await expect(
      replyToModmailThread(owner, access, WEB_PROVENANCE, 'Moderator reply after resolve'),
    ).rejects.toMatchObject({ status: 409 })
    expect(await getConversationMessages(thread.id)).toEqual([])
    expect(await getTestConversationParticipants(thread.id)).toEqual([
      expect.objectContaining({ user_id: subject.id }),
    ])
  })
})
