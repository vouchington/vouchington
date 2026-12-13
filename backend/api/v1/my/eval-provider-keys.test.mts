import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { randomBytes } from 'node:crypto'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { evalConfig } from '@services/evals/config'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { savePersonalKey } from '@services/evals/provider-keys'
import { describe, expect, it, onTestFinished, vi } from 'vitest'

describe('personal credential ownership', () => {
  it.each([false, true])(
    'limits listing and revocation to the owner without a role or rollout (suspended=%s)',
    async suspended => {
      vi.stubEnv(
        'VOUCHA_STORED_SECRET_ENCRYPTION_KEYS',
        `test:base64url:${randomBytes(32).toString('base64url')}`,
      )
      onTestFinished(() => {
        vi.unstubAllEnvs()
      })
      const owner = await createTestUser()
      const other = await createTestUser()
      const reset = overrideDynamicConfigFieldsForTest(evalConfig, { moderator_enabled: true })
      onTestFinished(reset)
      const saved = await savePersonalKey(
        owner.id,
        'openai',
        randomBytes(32).toString('hex'),
        async () => true,
      )
      onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { moderator_enabled: false }))
      onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: false }))
      const path = '/api/v1/my/eval-provider-keys'
      const stranger = createRequest()
      await stranger.authenticateAs(other)
      if (suspended) await suspendUserForTest(other.id)
      expect((await stranger.get(path).expect(200)).body.results).toEqual([])
      await stranger.delete(`${path}/${saved.id}`).expect(200)
      const request = createRequest()
      await request.authenticateAs(owner)
      if (suspended) await suspendUserForTest(owner.id)
      await request.get(`${path}?unknown=1`).expect(422)
      expect((await request.get(path).expect(200)).body.results).toEqual([saved])
      await request.delete(`${path}/${saved.id}`).expect(200)
      expect((await request.get(path).expect(200)).body.results).toEqual([])
    },
  )
})
