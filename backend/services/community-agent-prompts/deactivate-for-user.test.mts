import { it, expect, describe, beforeAll, onTestFinished } from 'vitest'
import {
  createTestUser,
  getCommunityAgentPromptChangeRowsForTest,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { communityAgentPromptsConfig } from './config.mts'
import { deactivateCommunityPromptsForUser } from './deactivate-for-user.mts'
import { getCommunityAgentPrompt } from './get.mts'
import type { PrivateUser } from '@services/users/types'
import type { Community } from '@services/communities/types'
import { getUsedSlotsForUser } from './slots.mts'

describe('deactivate-for-user', () => {
  let user: PrivateUser
  let community: Community

  beforeAll(async () => {
    await communityAgentPromptsConfig.waitForInitialization()
    await communityAgentPromptsConfig.close()
    user = await createTestUser()
    community = await insertTestCommunity({ createdById: user.id })
  })

  describe('deactivateCommunityPromptsForUser', () => {
    it('deactivates and audits every allocated prompt across pages', async () => {
      const [p1, p2] = await Promise.all([
        insertTestCommunityAgentPrompt({
          communityId: community.id,
          createdById: user.id,
          slotAllocated: true,
        }),
        insertTestCommunityAgentPrompt({
          communityId: community.id,
          createdById: user.id,
          slotAllocated: true,
        }),
      ])

      onTestFinished(
        overrideDynamicConfigFieldsForTest(communityAgentPromptsConfig, {
          prompts_per_user_per_community: 1,
        }),
      )
      await deactivateCommunityPromptsForUser(user.id, user.id, community.id)

      for (const prompt of [p1, p2]) {
        const changes = await getCommunityAgentPromptChangeRowsForTest(prompt.id)
        expect(changes.map(change => change.revision_type)).toEqual(['deactivated'])
      }

      const [r1, r2] = await Promise.all([
        getCommunityAgentPrompt(p1.id),
        getCommunityAgentPrompt(p2.id),
      ])
      expect(r1!.is_slot_allocated).toBe(false)
      expect(r1!.deactivated_at).not.toBeNull()
      expect(r1!.activated_at).toBeNull()
      expect(r2!.is_slot_allocated).toBe(false)
      expect(r2!.deactivated_at).not.toBeNull()
      expect(await getUsedSlotsForUser(user.id)).toBe(0)
    })

    it('does not affect unallocated prompts', async () => {
      const c = await insertTestCommunity({ createdById: user.id })
      const unallocated = await insertTestCommunityAgentPrompt({
        communityId: c.id,
        createdById: user.id,
      })

      await deactivateCommunityPromptsForUser(user.id, user.id, c.id)

      const fetched = await getCommunityAgentPrompt(unallocated.id)
      expect(fetched!.is_slot_allocated).toBe(false)
      expect(fetched!.deactivated_at).toBeNull()
    })

    it('does not affect prompts in other communities', async () => {
      const communityA = await insertTestCommunity({ createdById: user.id })
      const communityB = await insertTestCommunity({ createdById: user.id })

      const promptInA = await insertTestCommunityAgentPrompt({
        communityId: communityA.id,
        createdById: user.id,
        slotAllocated: true,
      })

      await deactivateCommunityPromptsForUser(user.id, user.id, communityB.id)

      // promptInA should be unaffected
      const fetched = await getCommunityAgentPrompt(promptInA.id)
      expect(fetched!.is_slot_allocated).toBe(true)
    })

    it('does not affect prompts owned by other users', async () => {
      const otherUser = await createTestUser()
      const c = await insertTestCommunity({ createdById: user.id })
      const promptByOther = await insertTestCommunityAgentPrompt({
        communityId: c.id,
        createdById: otherUser.id,
        slotAllocated: true,
      })

      await deactivateCommunityPromptsForUser(user.id, user.id, c.id)

      const fetched = await getCommunityAgentPrompt(promptByOther.id)
      expect(fetched!.is_slot_allocated).toBe(true)
    })

    it('is a no-op for user with no prompts in community', async () => {
      const emptyUser = await createTestUser()
      const c = await insertTestCommunity({ createdById: emptyUser.id })
      // Should not throw
      await expect(
        deactivateCommunityPromptsForUser(emptyUser.id, emptyUser.id, c.id),
      ).resolves.toBeUndefined()
    })
  })
})
