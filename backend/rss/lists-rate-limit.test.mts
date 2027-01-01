import { describe, expect, it, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertTestList } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { listRssConfig } from '@services/lists'
import './index.mts'

describe('list RSS request limits', () => {
  it('allows four feeds from one reader and charges case variants to the same list', async () => {
    const owner = await createTestUser()
    const lists = await Promise.all(
      ['Books', 'Music', 'Film', 'Games'].map(name =>
        insertTestList({ ownerUserId: owner.id, name, visibility: 'public' }),
      ),
    )
    const reader = createRequest()
    await Promise.all(lists.map(list => reader.get(`/rss/lists/${list.id}`).expect(200)))
    onTestFinished(
      overrideDynamicConfigFieldsForTest(listRssConfig, { requests_per_list_per_minute: 1 }),
    )
    const refusal = await reader.get(`/rss/lists/${lists[0]!.id.toUpperCase()}`).expect(429)
    expect(Number(refusal.headers['retry-after'])).toBeGreaterThan(0)
    await createRequest().get(`/rss/lists/${lists[0]!.id}`).expect(200)
  })

  it('charges missing lists to the client ceiling before lookup', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(listRssConfig, { requests_per_client_per_minute: 1 }),
    )
    const reader = createRequest()
    await reader.get(`/rss/lists/${crypto.randomUUID()}`).expect(404)
    const refusal = await reader.get(`/rss/lists/${crypto.randomUUID()}`).expect(429)
    expect(Number(refusal.headers['retry-after'])).toBeGreaterThan(0)
  })
})
