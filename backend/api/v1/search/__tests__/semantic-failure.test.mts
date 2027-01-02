import { afterEach, describe, expect, it, vi } from 'vitest'
import * as errors from '@modules/on-error'
import * as embeddings from '@services/embeddings/search/get-cached'
import { featureFlagsConfig } from '@services/feature-flags/config'
import { createTestPost, createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'

describe('GET /api/v1/search embedding failures', () => {
  useFeatureFlags('semanticOmnisearch')
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  async function startSearch() {
    const user = await createTestUser()
    const query = `rain${crypto.randomUUID().replaceAll('-', '')}`
    const post = await createTestPost({ user, title: query, markdown: query })
    const request = createRequest()
    await request.authenticateAs(user)
    const search = async () => (await request.get(`/api/v1/search?q=${query}`).expect(200)).body
    const restore = overrideDynamicConfigFieldsForTest(featureFlagsConfig, {
      semanticOmnisearch: false,
    })
    const words = await search().finally(restore)
    expect(words.posts).toContainEqual(expect.objectContaining({ id: post.id }))

    const report = vi.spyOn(errors, 'default')
    const lookup = Promise.withResolvers<number[]>()
    const started = Promise.withResolvers<void>()
    vi.spyOn(embeddings, 'getCachedSearchEmbedding').mockImplementation(() => {
      started.resolve()
      return lookup.promise
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const response = search()
    await started.promise
    return { response, words, report, lookup }
  }

  it('reports an early rejection once and keeps word results', async () => {
    const { response, words, report, lookup } = await startSearch()
    const failure = new Error('embedding unavailable')
    lookup.reject(failure)
    expect(await response).toEqual(words)
    expect(report).toHaveBeenCalledExactlyOnceWith(failure)
  })

  it('reports a late rejection once after returning word results', async () => {
    const { response, words, report, lookup } = await startSearch()
    await vi.advanceTimersByTimeAsync(100)
    expect(await response).toEqual(words)
    expect(report).not.toHaveBeenCalled()

    const failure = new Error('late embedding failure')
    lookup.reject(failure)
    await vi.advanceTimersByTimeAsync(0)
    expect(report).toHaveBeenCalledExactlyOnceWith(failure)
  })
})
