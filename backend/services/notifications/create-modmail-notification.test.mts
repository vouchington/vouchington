import { it, expect, describe } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  createTestModmailThread,
  getTestNotificationPushIntent,
} from '@voucha/test-helpers'
import { createModmailNotifications } from './create-modmail-notification.mts'
import { listNotifications } from './list.mts'

async function setupCommunityAndThread(ownerId: string, subjectId: string) {
  const community = await insertTestCommunity({ createdById: ownerId })
  await insertTestCommunityMember({ communityId: community.id, userId: ownerId, role: 'owner' })
  const thread = await createTestModmailThread({
    communityId: community.id,
    subjectUserId: subjectId,
    modUserId: ownerId,
  })
  return { community, thread }
}

describe('create-modmail-notification', () => {
  it('upserts on conflict', async () => {
    const owner = await createTestUser()
    const subject = await createTestUser()
    const { community, thread } = await setupCommunityAndThread(owner.id, subject.id)

    const first = await createModmailNotifications([owner.id], thread.id, community.id)
    expect(first).toHaveLength(1)
    expect(first[0]!.user_id).toBe(owner.id)
    expect(first[0]!.id).toBeTruthy()

    const second = await createModmailNotifications([owner.id], thread.id, community.id)
    expect(second).toHaveLength(1)
    expect(second[0]!.user_id).toBe(owner.id)
    expect(second[0]!.id).not.toBe(first[0]!.id)
    const page = await listNotifications(owner.id)
    expect(page.notifications[second[0]!.id]?.target_path).toBe(
      `/messages/modmail/${community.id}/${thread.id}`,
    )
    expect(await getTestNotificationPushIntent(owner.id, first[0]!.id)).toBeUndefined()
    expect(await getTestNotificationPushIntent(owner.id, second[0]!.id)).toMatchObject({
      status: 'pending',
      conversation_id: thread.id,
    })
  })
})
