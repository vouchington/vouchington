import { onTestFinished } from 'vitest'
import { moderatorEvalsConfig } from '../../services/evals/moderator-evals-config.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'

export async function setupModerator(enabled: boolean) {
  await moderatorEvalsConfig.waitForInitialization()
  onTestFinished(
    overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled, plus_slots: 1 }),
  )
  const moderator = await createTestUser()
  const community = await insertTestCommunity({ createdById: moderator.id })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: moderator.id,
    role: 'owner',
  })
  const request = createRequest()
  await request.authenticateAs(moderator)
  const path = `/api/v1/communities/${community.slug}/personal-evals`
  return { request, moderator, community, path }
}
