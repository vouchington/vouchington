import { createTestPost } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { describe, expect, it } from 'vitest'
import { createLink, createPair, search } from '@voucha/test-helpers/api/web-search-links'

describe('Surprise me', () => {
  it.each(['community', 'following'])('omits post-only links in %s', async scope => {
    const { viewer, friend } = await createPair()
    const link = await createLink()
    await createTestPost({ user: friend, post_type: 'link', url_id: link.urlId })
    const query = `site:${link.host}`
    const page = await search(viewer, { scope, query })
    expect(page.results.map(row => row.url.id)).toEqual([link.urlId])
    const agent = createRequest()
    await agent.authenticateAs(viewer)
    const response = await agent
      .get('/api/v1/web-search/random')
      .query({ scope, query })
      .expect(200)
    expect(response.body.result).toBeNull()
  })

  it('needs an account to pick from people you follow', async () => {
    await createRequest().get('/api/v1/web-search/random?scope=following').expect(401)
  })
})
