import { GlideClient } from '@valkey/valkey-glide'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { requestPaths } from '@voucha/test-helpers/api/statement-requests'
import { seedStatementNeighbors } from '@voucha/test-helpers/api/statement-neighbors'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'

const GENERATION_KEY = 'anonymous-cache:legal-generation'

const ROUTES = [
  '/api/v1/search',
  '/api/v1/communities/:idOrSlug/news',
  '/api/v1/rss-feed-items',
  '/api/v1/communities/:idOrSlug/posts',
  '/api/v1/posts/:idOrSlug/descendants',
  '/api/v1/posts',
  '/api/v1/posts/:idOrSlug/ancestors',
  '/api/v1/hostnames',
] as const

describe('anonymous cache generation Valkey reads', () => {
  let paths: Record<string, string>

  beforeAll(async () => {
    const fixtures = await requestPaths()
    paths = fixtures.paths
    await seedStatementNeighbors()
  })

  it.each(ROUTES)('reads the generation at most once for warm GET %s', async template => {
    const url = paths[template] ?? template
    const agent = createRequest()
    await settleCacheFills(() => agent.get(url).expect(200))

    let reads = 0
    const originalGet = GlideClient.prototype.get
    const spy = vi.spyOn(GlideClient.prototype, 'get').mockImplementation(function (
      this: GlideClient,
      key,
      options,
    ) {
      if (String(key) === GENERATION_KEY) reads++
      return originalGet.call(this, key, options)
    })
    try {
      await agent.get(url).expect(200)
    } finally {
      spy.mockRestore()
    }
    expect(reads).toBe(1)
  })
})
