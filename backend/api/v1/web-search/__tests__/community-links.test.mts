import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  blockUser,
  createTestPost,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  followUser,
  insertEntityRelation,
  insertRssFeedItemVote,
  insertTestCrawl,
  insertTestList,
  insertTestPostVote,
  insertTestUrl,
  insertTestUrlHostname,
  saveTestListPost,
  setTestListVisibility,
  suspendTestUser,
  updateTestEntityRelationCreatedAt,
} from '@voucha/test-helpers'
import {
  sharePostWithFollowers,
  shareRssFeedItemWithFollowers,
} from '@services/follower-distributions'
import type { PrivateUser } from '@services/users/types'

type Result = {
  url: { id: string }
  title: string | null
  vouches: { count: number; viewer_vouch_url_id: string | null }
  endorsements: { signal: string; users: { id: string }[] }[]
}

const VOUCH = 'relation__user__vouch__url'

async function createLink(host = `link-${randomUUID()}.com`, canonicalUrlId?: string) {
  const hostnameId = await insertTestUrlHostname({ hostname: host, is_crawlable: true })
  const urlId = await insertTestUrl({
    url: `https://${host}/${randomUUID()}`,
    hostnameId,
    canonicalUrlId,
  })
  return { host, urlId }
}

async function search(viewer: PrivateUser | null, params: Record<string, string>) {
  const request = createRequest()
  if (viewer) await request.authenticateAs(viewer)
  const response = await request
    .get(`/api/v1/web-search?${new URLSearchParams(params).toString()}`)
    .expect(200)
  return response.body as {
    results: Result[]
    page_info: { has_next_page: boolean; end_cursor: string | null }
  }
}

const following = async (viewer: PrivateUser, params: Record<string, string> = {}) =>
  (await search(viewer, { scope: 'following', ...params })).results

async function createPair() {
  const [viewer, friend] = await Promise.all([createTestUser(), createTestUser()])
  await followUser(viewer, friend)
  return { viewer, friend }
}

async function setPrivacy(user: PrivateUser, settings: Record<string, string>) {
  const request = createRequest()
  await request.authenticateAs(user)
  await request.patch(`/api/v1/users/${user.id}`).send(settings).expect(200)
}

const endorsementsOf = (results: Result[], urlId: string) =>
  results
    .find(result => result.url.id === urlId)
    ?.endorsements.map(({ signal, users }) => [signal, users.map(user => user.id)])

describe('GET /api/v1/web-search?scope=following', () => {
  it('requires sign-in', async () => {
    await createRequest().get('/api/v1/web-search?scope=following').expect(401)
  })

  it('lists a vouched link with who vouched, its title and count, and ignores strangers', async () => {
    const { viewer, friend } = await createPair()
    const stranger = await createTestUser()
    const [link, other] = await Promise.all([createLink(), createLink()])
    await insertTestCrawl({
      urlId: link.urlId,
      statusCode: 200,
      title: 'A page title',
      markdown: 'A page',
      metaTags: { 'og:description': 'x'.repeat(600) },
    })
    await insertEntityRelation(VOUCH, friend.id, link.urlId)
    await insertEntityRelation(VOUCH, stranger.id, link.urlId)
    await insertEntityRelation(VOUCH, stranger.id, other.urlId)

    const results = await following(viewer)

    expect(results.map(result => result.url.id)).toEqual([link.urlId])
    expect(endorsementsOf(results, link.urlId)).toEqual([['vouched', [friend.id]]])
    expect(results[0]).toMatchObject({
      title: 'A page title',
      description: 'x'.repeat(500),
      vouches: { count: 2, viewer_vouch_url_id: null },
    })
  })

  it('lists links a friend posted, upvoted, shared and listed', async () => {
    const { viewer, friend } = await createPair()
    const author = await createTestUser()
    const [posted, upvoted, shared, listed] = await Promise.all([
      createLink(),
      createLink(),
      createLink(),
      createLink(),
    ])
    const linkPost = (user: PrivateUser, urlId: string) =>
      createTestPost({ user, post_type: 'link', url_id: urlId })
    await linkPost(friend, posted.urlId)
    const [upvotedPost, sharedPost, listedPost] = await Promise.all([
      linkPost(author, upvoted.urlId),
      linkPost(author, shared.urlId),
      linkPost(author, listed.urlId),
    ])
    await insertTestPostVote(upvotedPost.id, friend.id, '127.0.0.1', 1)
    await sharePostWithFollowers(friend, sharedPost.id)
    const list = await insertTestList({
      ownerUserId: friend.id,
      name: 'Links',
      visibility: 'public',
    })
    await saveTestListPost(list.id, listedPost.id)

    const results = await following(viewer)

    expect(endorsementsOf(results, posted.urlId)).toEqual([['posted', [friend.id]]])
    expect(endorsementsOf(results, upvoted.urlId)).toEqual([['upvoted', [friend.id]]])
    expect(endorsementsOf(results, shared.urlId)).toEqual([['shared', [friend.id]]])
    expect(endorsementsOf(results, listed.urlId)).toEqual([['listed', [friend.id]]])

    await setTestListVisibility(list.id, 'private')
    expect(endorsementsOf(await following(viewer), listed.urlId)).toBeUndefined()
  })

  it('lists news a friend upvoted or shared, and drops a withdrawn upvote', async () => {
    const { viewer, friend } = await createPair()
    const topic = await createTestTopic()
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const [upvoted, withdrawn, shared] = await Promise.all([
      createTestRssFeedItemWithUrl(feedId),
      createTestRssFeedItemWithUrl(feedId),
      createTestRssFeedItemWithUrl(feedId),
    ])
    await insertRssFeedItemVote(friend.id, upvoted.id, 1)
    await insertRssFeedItemVote(friend.id, withdrawn.id, 1)
    await insertRssFeedItemVote(friend.id, withdrawn.id, 0)
    await shareRssFeedItemWithFollowers(friend, shared.id)

    const results = await following(viewer)

    expect(endorsementsOf(results, upvoted.urlId)).toEqual([['upvoted', [friend.id]]])
    expect(endorsementsOf(results, shared.urlId)).toEqual([['shared', [friend.id]]])
    expect(endorsementsOf(results, withdrawn.urlId)).toBeUndefined()
  })

  it('never reveals an anonymous post or a private save', async () => {
    const { viewer, friend } = await createPair()
    const [anonymous, saved] = await Promise.all([createLink(), createLink()])
    await createTestPost({
      user: friend,
      post_type: 'link',
      url_id: anonymous.urlId,
      is_anonymous: true,
    })
    await insertEntityRelation('relation__user__save__url', friend.id, saved.urlId)

    expect(await following(viewer)).toEqual([])
  })

  it('never names the author of an anonymous post through their own activity on it', async () => {
    const { viewer, friend } = await createPair()
    const reader = await createTestUser()
    await followUser(viewer, reader)
    const link = await createLink()
    const post = await createTestPost({
      user: friend,
      post_type: 'link',
      url_id: link.urlId,
      is_anonymous: true,
    })
    // Creating a post adds its author's upvote.
    await insertTestPostVote(post.id, friend.id, '127.0.0.1', 1)
    const list = await insertTestList({
      ownerUserId: friend.id,
      name: 'Links',
      visibility: 'public',
    })
    await saveTestListPost(list.id, post.id)
    expect(await following(viewer)).toEqual([])

    await insertTestPostVote(post.id, reader.id, '127.0.0.1', 1)
    expect(endorsementsOf(await following(viewer), link.urlId)).toEqual([['upvoted', [reader.id]]])
  })

  it('hides a post the viewer cannot read, even when a friend upvoted it', async () => {
    const { viewer, friend } = await createPair()
    const author = await createTestUser()
    const link = await createLink()
    const post = await createTestPost({
      user: author,
      post_type: 'link',
      url_id: link.urlId,
      privacy: 'private',
      broadcast: 'followers',
    })
    await insertTestPostVote(post.id, friend.id, '127.0.0.1', 1)

    expect(await following(viewer)).toEqual([])
  })

  it('follows the likes setting for vouches', async () => {
    const { viewer, friend } = await createPair()
    const link = await createLink()
    await insertEntityRelation(VOUCH, friend.id, link.urlId)

    await setPrivacy(friend, { likes_visibility: 'nobody' })
    expect(await following(viewer)).toEqual([])
    await setPrivacy(friend, { likes_visibility: 'mutual_followers' })
    expect(await following(viewer)).toEqual([])
    await followUser(friend, viewer)
    expect(await following(viewer)).toHaveLength(1)
  })

  it.each([
    ['suspended', (_viewer: PrivateUser, friend: PrivateUser) => suspendTestUser(friend.id)],
    ['blocking', (viewer: PrivateUser, friend: PrivateUser) => blockUser(friend, viewer)],
  ])('leaves out a %s friend', async (_name, apply) => {
    const { viewer, friend } = await createPair()
    const link = await createLink()
    await insertEntityRelation(VOUCH, friend.id, link.urlId)
    expect(await following(viewer)).toHaveLength(1)
    await apply(viewer, friend)
    expect(await following(viewer)).toEqual([])
  })

  it('merges addresses of one page and orders by newest activity across pages', async () => {
    const { viewer, friend } = await createPair()
    const [older, page] = await Promise.all([createLink(), createLink()])
    const variant = await createLink(undefined, page.urlId)
    await insertEntityRelation(VOUCH, friend.id, page.urlId)
    await insertEntityRelation(VOUCH, friend.id, older.urlId)
    await insertEntityRelation(VOUCH, friend.id, variant.urlId)
    const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    await updateTestEntityRelationCreatedAt(VOUCH, friend.id, page.urlId, daysAgo(3))
    await updateTestEntityRelationCreatedAt(VOUCH, friend.id, older.urlId, daysAgo(2))

    const first = await search(viewer, { scope: 'following', limit: '1' })
    expect(first.results.map(result => result.url.id)).toEqual([page.urlId])
    expect(first.results[0]!.vouches.count).toBe(1)
    expect(first.page_info.has_next_page).toBe(true)
    const second = await search(viewer, {
      scope: 'following',
      limit: '1',
      after: first.page_info.end_cursor!,
    })
    expect(second.results.map(result => result.url.id)).toEqual([older.urlId])
    expect(second.page_info.has_next_page).toBe(false)
  })

  it('filters by text and by site with its subdomains', async () => {
    const { viewer, friend } = await createPair()
    const host = `site-${randomUUID()}.com`
    const [root, sub, lookalike] = await Promise.all([
      createLink(host),
      createLink(`blog.${host}`),
      createLink(`not${host}`),
    ])
    for (const { urlId } of [root, sub, lookalike])
      await insertEntityRelation(VOUCH, friend.id, urlId)

    const ids = (results: Result[]) => results.map(result => result.url.id).toSorted()
    expect(ids(await following(viewer, { query: `site:${host}` }))).toEqual(
      [root.urlId, sub.urlId].toSorted(),
    )
    expect(ids(await following(viewer, { query: `blog site:${host}` }))).toEqual([sub.urlId])
  })
})

describe('GET /api/v1/web-search?scope=community', () => {
  it('shows signed-out visitors vouched links without naming anyone', async () => {
    const voucher = await createTestUser()
    const link = await createLink()
    await insertEntityRelation(VOUCH, voucher.id, link.urlId)

    const { results } = await search(null, { scope: 'community', query: `site:${link.host}` })

    expect(endorsementsOf(results, link.urlId)).toEqual([['vouched', []]])
    expect(results[0]!.vouches).toEqual({ count: 1, viewer_vouch_url_id: null })
  })

  it('includes posted links', async () => {
    const [viewer, author] = await Promise.all([createTestUser(), createTestUser()])
    const link = await createLink()
    await createTestPost({ user: author, post_type: 'link', url_id: link.urlId })
    const { results } = await search(viewer, { scope: 'community', query: `site:${link.host}` })
    expect(endorsementsOf(results, link.urlId)).toEqual([['posted', []]])
  })
})

describe('GET /api/v1/web-search site filter', () => {
  it('lists one site without other text', async () => {
    const [link, other] = await Promise.all([createLink(), createLink()])
    const { results } = await search(null, { query: `site:${link.host}` })
    expect(results.map(result => result.url.id)).toEqual([link.urlId])
    expect(results.map(result => result.url.id)).not.toContain(other.urlId)
  })
})
