import { describe, expect, it, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createTestTopic,
  insertTestList,
  setTestListVisibility,
} from '@voucha/test-helpers'
import { processUserDeletionPhaseBatch } from '@services/users/delete-phases'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { relationLimitsConfig } from '@services/entity-relations/relation-limits'

describe('REST relation capacity', () => {
  it.each([
    ['private', 'list'],
    ['unlisted', 'account'],
  ] as const)(
    'counts a hidden (%s) list until %s deletion releases its follow slot',
    async (visibility, removal) => {
      await relationLimitsConfig.waitForInitialization()
      onTestFinished(overrideDynamicConfigFieldsForTest(relationLimitsConfig, { follow_list: 1 }))
      const [reader, owner, other] = await Promise.all([
        createTestUser(),
        createTestUser(),
        createTestUser(),
      ])
      const [first, second] = await Promise.all([
        insertTestList({ ownerUserId: owner.id, name: 'First', visibility: 'public' }),
        insertTestList({ ownerUserId: other.id, name: 'Second', visibility: 'public' }),
      ])
      const request = createRequest()
      await request.authenticateAs(reader)
      const replacement = `/api/v1/bookmarks/list/${second.id}/follow`
      await request.put(`/api/v1/bookmarks/list/${first.id}/follow`).expect(200)
      await setTestListVisibility(first.id, visibility)
      const refusal = await request.put(replacement).expect(409)
      expect(refusal.body.code).toBe('RELATION_LIMIT_REACHED')
      if (removal === 'account') {
        await processUserDeletionPhaseBatch({
          requestId: crypto.randomUUID(),
          processingAttemptId: crypto.randomUUID(),
          userId: owner.id,
          phase: 'user-relations',
          batchSize: 1,
        })
      } else {
        const ownerRequest = createRequest()
        await ownerRequest.authenticateAs(owner)
        await ownerRequest.delete(`/api/v1/lists/${first.id}`).expect(204)
      }
      await request.put(replacement).expect(200)
    },
  )

  it('returns the stable refusal code and allows active bookmark retries', async () => {
    await relationLimitsConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(relationLimitsConfig, { follow_topic: 1 }))
    const user = await createTestUser()
    const [first, second] = await Promise.all([createTestTopic(), createTestTopic()])
    const request = createRequest()
    await request.authenticateAs(user)
    await request.put(`/api/v1/bookmarks/topic/${first.id}/follow`).expect(200)
    await request.put(`/api/v1/bookmarks/topic/${first.id}/follow`).expect(200)
    const bookmark = await request.put(`/api/v1/bookmarks/topic/${second.id}/follow`).expect(409)
    expect(bookmark.body.code).toBe('RELATION_LIMIT_REACHED')
  })
})
