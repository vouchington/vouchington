import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestPost,
  createTestUser,
  followUser,
  insertTestList,
  insertTestPostVote,
  insertTestUrl,
  insertTestUrlHostname,
  saveTestListPost,
} from '@voucha/test-helpers'

type Result = { url: { id: string }; endorsements: { signal: string; users: { id: string }[] }[] }

describe('GET /api/v1/web-search with an anonymous post', () => {
  it('never names the author of an anonymous post through their own activity on it', async () => {
    const [viewer, author, reader] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await followUser(viewer, author)
    await followUser(viewer, reader)
    const host = `link-${randomUUID()}.com`
    const hostnameId = await insertTestUrlHostname({ hostname: host, is_crawlable: true })
    const urlId = await insertTestUrl({ url: `https://${host}/page`, hostnameId })
    const post = await createTestPost({
      user: author,
      post_type: 'link',
      url_id: urlId,
      is_anonymous: true,
    })
    // Creating a post adds its author's upvote.
    await insertTestPostVote(post.id, author.id, '127.0.0.1', 1)
    const list = await insertTestList({
      ownerUserId: author.id,
      name: 'Links',
      visibility: 'public',
    })
    await saveTestListPost(list.id, post.id)

    const request = createRequest()
    await request.authenticateAs(viewer)
    const endorsements = async (scope: 'community' | 'following') => {
      const params = new URLSearchParams({ scope, query: host })
      const { body } = await request.get(`/api/v1/web-search?${params.toString()}`).expect(200)
      return (body.results as Result[])
        .find(result => result.url.id === urlId)
        ?.endorsements.map(({ signal, users }) => [signal, users.map(user => user.id)])
    }

    expect(await endorsements('following')).toBeUndefined()
    // Community names nobody, so the link itself stays.
    expect(await endorsements('community')).toContainEqual(['posted', []])

    await insertTestPostVote(post.id, reader.id, '127.0.0.1', 1)
    expect(await endorsements('following')).toEqual([['upvoted', [reader.id]]])
  })
})
