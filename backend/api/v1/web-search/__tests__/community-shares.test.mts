import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestPost,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  insertEntityRelation,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import { createLink, endorsementsOf, search } from '@voucha/test-helpers/api/web-search-links'
import { refreshEntityRelationVoteStatsById } from '@services/elections-votes/entity-relation/refresh-stats'
import { upsertEntityRelation } from '@services/entity-relations'
import { entityRelationMetadatum } from '@services/entity-relations/metadata'
import {
  sharePostWithFollowers,
  shareRssFeedItemWithFollowers,
} from '@services/follower-distributions'

type Result = { url: { id: string }; endorsements: { signal: string; users: unknown[] }[] }

describe('GET /api/v1/web-search?scope=community shares', () => {
  it('counts shared posts and news only while the sender shows shares to everyone', async () => {
    const [sharer, author, viewer, topic] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestTopic(),
    ])
    const host = `link-${randomUUID()}.com`
    const hostnameId = await insertTestUrlHostname({ hostname: host, is_crawlable: true })
    const urlId = await insertTestUrl({ url: `https://${host}/page`, hostnameId })
    const post = await createTestPost({ user: author, post_type: 'link', url_id: urlId })
    const item = await createTestRssFeedItemWithUrl(await createTestRssFeedWithTiming(topic.id))
    await sharePostWithFollowers(sharer, post.id)
    await shareRssFeedItemWithFollowers(sharer, item.id)

    // Signed-in results are not cached, so the second read sees the changed setting.
    const request = createRequest()
    await request.authenticateAs(viewer)
    const signals = async (query: string, id: string) => {
      const params = new URLSearchParams({ scope: 'community', query })
      const { body } = await request.get(`/api/v1/web-search?${params.toString()}`).expect(200)
      return (body.results as Result[])
        .find(result => result.url.id === id)
        ?.endorsements.map(({ signal, users }) => [signal, users])
    }
    // The item's address ends with the random part of its guid.
    const itemQuery = item.guid.replace('guid-', '')

    expect(await signals(host, urlId)).toEqual([
      ['posted', []],
      ['shared', []],
    ])
    expect(await signals(itemQuery, item.urlId)).toEqual([['shared', []]])

    const settings = createRequest()
    await settings.authenticateAs(sharer)
    await settings
      .patch(`/api/v1/users/${sharer.id}`)
      .send({ shares_visibility: 'followers' })
      .expect(200)

    expect(await signals(host, urlId)).toEqual([['posted', []]])
    expect(await signals(itemQuery, item.urlId)).toBeUndefined()
  })

  it('counts a share for each upvoted link related to the post, and only those', async () => {
    const [sharer, author, viewer] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const [upvoted, unvoted] = await Promise.all([createLink(), createLink()])
    const post = await createTestPost({ user: author })
    await insertEntityRelation('relation__post__related__url', post.id, unvoted.urlId)
    const relatedUrl = entityRelationMetadatum.find(
      ({ subject_type, predicate, object_type }) =>
        subject_type === 'post' && predicate === 'related' && object_type === 'url',
    )!
    // Adding a related link also upvotes it.
    const [relation] = await upsertEntityRelation(author, relatedUrl, { id: post.id }, [
      { id: upvoted.urlId },
    ])
    await refreshEntityRelationVoteStatsById(relation!.id!)
    await sharePostWithFollowers(sharer, post.id)

    const endorsements = async ({ host, urlId }: typeof upvoted) =>
      endorsementsOf((await search(viewer, { scope: 'community', query: host })).results, urlId)
    expect(await endorsements(upvoted)).toEqual([
      ['posted', []],
      ['shared', []],
    ])
    expect(await endorsements(unvoted)).toBeUndefined()
  })
})
