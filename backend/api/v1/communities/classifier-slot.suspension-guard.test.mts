import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  createTestMembership,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { ACCOUNT_SUSPENDED } from '@modules/on-error/error-codes'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import {
  claimCommunityClassifierSlot,
  getCommunityClassifierSlot,
} from '@services/classifiers/community-slots'

describe('community classifier slot suspension guards', () => {
  it.each(['PUT', 'DELETE'] as const)(
    'rejects a suspended moderator %s without changing their slots',
    async method => {
      await moderatorEvalsConfig.waitForInitialization()
      onTestFinished(
        overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true, plus_slots: 1 }),
      )
      const moderator = await createTestUser()
      await createTestMembership({ user_id: moderator.id, plan: 'plus' })
      const community = await insertTestCommunity({ createdById: moderator.id })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: moderator.id,
        role: 'owner',
      })
      // DELETE needs a slot to lose; PUT must start with none to gain.
      const claimed =
        method === 'DELETE' ? await claimCommunityClassifierSlot(moderator.id, community.id) : 'ok'
      expect(claimed).toBe('ok')
      const before = await getCommunityClassifierSlot(moderator.id, community.id)
      expect(before.used).toBe(method === 'DELETE' ? 1 : 0)

      await suspendUserForTest(moderator.id)
      const request = createRequest()
      await request.authenticateAs(moderator)
      const path = `/api/v1/communities/${community.slug}/classifier-slot`
      const response =
        method === 'PUT' ? await request.put(path).send({}) : await request.delete(path)

      expect(response.status).toBe(403)
      expect(response.body.code).toBe(ACCOUNT_SUSPENDED)
      expect(await getCommunityClassifierSlot(moderator.id, community.id)).toEqual(before)
    },
  )
})
