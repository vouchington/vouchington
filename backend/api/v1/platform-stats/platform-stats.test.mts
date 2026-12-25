import { afterAll, describe, expect, it } from 'vitest'
import { cacheValkeyClient } from '@data-stores/valkey/clients'
import { valkeyEvents } from 'valkyries'
import { createRequest } from '@voucha/test-helpers/api/server'
import { countCapturedQueriesByAnnotation, createTestUser } from '@voucha/test-helpers'
import { getPlatformStatsCached } from '@services/entity-fetch/search-caches'
import { createPlatformStatsLifecycle } from '@voucha/test-helpers/platform-stats-lifecycle'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'

describe('platform-stats', () => {
  afterAll(() => cacheValkeyClient.close())

  it('serializes the published platform snapshot as JSON', async () => {
    const lifecycle = await createPlatformStatsLifecycle()
    await lifecycle.withServer(async (address, trackWork) => {
      const expected = await trackWork(() => settleCacheFills(() => getPlatformStatsCached({})))
      const response = await createRequest(address).get('/api/v1/platform-stats').expect(200)
      expect(response.body).toEqual(expected)
    })
  })

  it('keeps signed-in viewers off the shared signed-out entry and preserves HTTP headers', async () => {
    const lifecycle = await createPlatformStatsLifecycle()
    const responses = await lifecycle.withServer(async (address, trackWork, key) => {
      const written = Promise.withResolvers<void>()
      void written.promise.catch(() => undefined)
      const onWrite = ({ cacheName, keys }: { cacheName: string; keys: string[] }) => {
        if (cacheName === 'platform_stats_anon' && keys.includes(key)) written.resolve()
      }
      const requestStats = (request: ReturnType<typeof createRequest>) =>
        request.get('/api/v1/platform-stats').expect(200)
      const anonymous = createRequest(address)
      const authenticated = [createRequest(address), createRequest(address)]
      await trackWork(async () => {
        for (const request of authenticated) await request.authenticateAs(await createTestUser())
      })
      lifecycle.cleanupAfterDrain(() => {
        valkeyEvents.off('cache:set', onWrite)
        written.reject(new Error('Stats lifecycle closed before cache write event'))
      })
      valkeyEvents.on('cache:set', onWrite)
      lifecycle.captureQueries()
      const [cold] = await Promise.all([requestStats(anonymous), written.promise])
      const captured = [cold]
      for (const request of authenticated) captured.push(await requestStats(request))
      return captured
    })
    const queries = lifecycle.stopQueries()
    const aggregateQueries = countCapturedQueriesByAnnotation(queries, 'getPlatformStats')
    // The signed-out fill, then one live read for each signed-in viewer.
    expect(aggregateQueries).toBe(3)
    for (const response of responses) {
      expect(response.body).toEqual(responses[0].body)
      for (const field of [
        'topic_count',
        'rss_feed_count',
        'post_count',
        'review_count',
        'experience_count',
        'hostname_count',
      ]) {
        expect(response.body).toHaveProperty(field)
        expect(typeof response.body[field]).toBe('number')
      }
    }
    expect(responses[0].headers['cache-control']).toBe('public')
    for (const response of responses.slice(1))
      expect(response.headers['cache-control'] ?? '').not.toContain('public')
  })
})
