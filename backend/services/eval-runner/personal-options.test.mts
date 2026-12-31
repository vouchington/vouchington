import { describe, expect, it, onTestFinished } from 'vitest'
import { runWithCapturedQueries } from '@data-stores/psql/query-capture'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { createTestUser, insertTestCommunity } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { personalOptions } from './personal.mts'

describe('personalOptions', () => {
  it('starts no reads before authorization in personalOptions', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const owner = await createTestUser()
    const unauthorized = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })

    const { queries } = await runWithCapturedQueries(async () => {
      await expect(
        personalOptions({ id: unauthorized.id, roles: [] }, community.id),
      ).rejects.toMatchObject({ status: 403 })
    })

    const texts = queries.map(query => query.text)
    expect(texts).toHaveLength(1)
    expect(texts[0]).toContain('/* authorizeEvalScope */')
    expect(texts.join('\n')).not.toContain('/* listPersonalKeys */')
    expect(texts.join('\n')).not.toContain('/* personalEvalOptions */')
    expect(texts.join('\n')).not.toContain('/* recentPersonalRuns */')
  })
})
