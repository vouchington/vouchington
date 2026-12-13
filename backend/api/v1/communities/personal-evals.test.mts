import { evalConfig } from '@services/evals/config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { moderatorEvalsConfig } from '@services/classifiers/moderator-evals-config'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'

async function setupModerator(enabled: boolean) {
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
  return {
    request,
    moderator,
    community,
    path: `/api/v1/communities/${community.slug}/personal-evals`,
  }
}

describe('personal eval controls', () => {
  it('denies reads and saves when the moderator rollout is disabled', async () => {
    const { request, path } = await setupModerator(false)
    await request.get(path).expect(404)
    await request.put(path).send({}).expect(404)
  })
  it('allows a free moderator to list their keys and rejects invalid credentials without echoing them', async () => {
    const { request, path } = await setupModerator(true)
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { moderator_enabled: true }))
    const response = await request.get(path).expect(200)
    expect(response.body).toMatchObject({ keys: [], sets: [] })
    await request
      .post(`${path}/suites`)
      .send({ rule: 'Mentions dogs', text: 'A dog', matches: true })
      .expect(200)
    const updated = await request.get(path).expect(200)
    expect(updated.body.sets).toHaveLength(1)
    const key = 'invalid credential containing spaces'
    const failure = await request.put(path).send({ provider: 'openai', api_key: key }).expect(400)
    expect(failure.text).not.toContain(key)
  })
})
