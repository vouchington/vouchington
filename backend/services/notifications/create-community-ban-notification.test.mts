import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestCommunity, insertTestCommunityBan } from '@voucha/test-helpers'
import { createCommunityBanNotification } from './create-community-ban-notification.mts'
import { listNotifications } from './list.mts'

describe('createCommunityBanNotification', () => {
  it('lets the banned person see which community banned them', async () => {
    const [owner, banned] = await Promise.all([createTestUser(), createTestUser()])
    const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    const ban = await insertTestCommunityBan({
      communityId: community.id,
      userId: banned.id,
      bannedById: owner.id,
    })

    await createCommunityBanNotification(banned.id, ban.id, community.id)

    const { notifications, communities } = await listNotifications(banned.id, { readOnly: false })
    expect(Object.values(notifications)).toMatchObject([
      { kind: 'community_ban', community_id: community.id, target_path: '/my/bans' },
    ])
    expect(communities[community.id]?.name).toBe(community.name)
  })
})
