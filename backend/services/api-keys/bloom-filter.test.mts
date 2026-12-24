import { beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createTestApiKey } from '@voucha/test-helpers/api-keys'
import {
  readBloomTestPageSize,
  recordedBloomKeys,
  withRecordedBloomRebuild,
} from '@voucha/test-helpers/bloom-rebuild-recording'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { rejectPostgresReadForTest } from '@voucha/test-helpers/injected-failures'
import { rebuildApiKeyBloomFilter } from './bloom-filter.mts'
import { hashApiKey } from './generate.mts'
import { revokeApiKey } from './revoke.mts'
import { apiKeyExpiryConfig } from './work-limits.mts'

const FILTER = { name: 'api-keys', readyKey: 'bloom-filter:api-keys:ready' }

describe('API-key Bloom rebuild pages', () => {
  const active: string[] = []
  let revoked: string

  beforeAll(async () => {
    const user = await createTestUser()
    const keys = []
    for (let index = 0; index < 6; index++)
      keys.push(await createTestApiKey(user.id, 'rss', `bloom page ${index}`, ['rss:read']))
    const [first, ...rest] = keys
    await revokeApiKey(user.id, first!.apiKey.id)
    revoked = hashApiKey(first!.rawKey).toString('hex')
    active.push(...rest.map(key => hashApiKey(key.rawKey).toString('hex')))
  })

  function usePageSize(size: number) {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(apiKeyExpiryConfig, { bloom_batch_size: size }),
    )
  }

  it('writes every active key once while holding no connection', async () => {
    const pageSize = await readBloomTestPageSize('api_keys')
    usePageSize(pageSize)
    await withRecordedBloomRebuild(FILTER, async steps => {
      await rebuildApiKeyBloomFilter()

      expect(recordedBloomKeys(steps, [...active, revoked])).toEqual(active.toSorted())
      const adds = steps.filter(step => step.command === 'add')
      expect(adds.length).toBeGreaterThan(1)
      expect(Math.max(...adds.map(step => step.keys.length))).toBeLessThanOrEqual(pageSize)
      expect(steps.map(step => step.command)).toEqual([
        'reserve',
        ...adds.map(() => 'add'),
        'rename',
        'ready',
      ])
      // No page is read before the building key is reserved.
      expect(steps[0]!.checkouts).toBe(0)
      expect(steps.map(step => step.held)).toEqual(steps.map(() => 0))
    })
  })

  it('discards the build when a later page fails', async () => {
    usePageSize(1)
    onTestFinished(
      rejectPostgresReadForTest(
        'readApiKeyHashBloomPage',
        new Error('later page failed'),
        undefined,
        values => values[0] !== '',
      ),
    )
    await withRecordedBloomRebuild(FILTER, async steps => {
      await expect(rebuildApiKeyBloomFilter()).rejects.toThrow('later page failed')
      expect(steps.map(step => step.command)).toEqual(['reserve', 'add', 'discard'])
    })
  })
})
