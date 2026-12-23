import { describe, expect, it, onTestFinished } from 'vitest'
import '@services/elections-votes/entity-relation/register-election-vote-handler'
import '@services/posts/register-post-related-urls-guard'
import '@services/urls/register-blocked-hostname-guard'
import {
  createTestPost,
  createTestUrlWithHostname,
  createTestUser,
  insertTestPost,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertTestEntityRelationVote } from '@voucha/test-helpers/entities/entity-relation-votes'
import { ensureValkeyCached } from '@voucha/test-helpers/valkey-cache-fill'
import { caches } from '@services/entity-cache/caches'
import { createEntityRelationElectionTarget } from '@services/elections-votes/entity-relation/target'
import { updateEntityRelationElectionVoteStatsFromPrimary } from '@services/elections-votes/entity-relation/vote-stats'
import { softDeleteEntityRelation } from '@services/entity-relations/delete'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { upsertEntityRelation } from '@services/entity-relations/upsert'
import { updateProfileMarkdown } from '@services/my/profile'
import { updatePost } from '@services/posts/update'
import { getHackerNewsUrlIdsByPostIds } from '@services/urls/hacker-news-post-urls'
import { deleteUser } from '@services/users/delete'
import { getPrivateUserByAny } from '@services/users/get'
import { getUserPublicByAnyCachedBatch } from '@services/users/get-public-cached'
import { webRiskConfig } from '@services/web-risk/config'

const relatedUrl = getEntityRelationMetadataOrThrow({
  subjectType: 'post',
  predicate: 'related',
  objectType: 'url',
})

/** An eviction leaves a marker that refuses refills for a while; drop it to cache again. */
async function primeRead(cache: { prefix: string }, key: string, read: () => Promise<unknown>) {
  await caches.users_private.getClient().del([`cache:${cache.prefix}:invalidation:{${key}}`])
  await ensureValkeyCached(cache as typeof caches.post_hacker_news_urls, key, read)
}

/** Reads the shared entry, leaving it cached so the next write has something to evict. */
async function primedUrlIds(postId: string): Promise<string[]> {
  const read = async () => (await getHackerNewsUrlIdsByPostIds([postId]))[postId] ?? []
  await primeRead(caches.post_hacker_news_urls, postId, read)
  return read()
}

describe('post Hacker News URL selection cache', () => {
  it('follows a related URL as votes and removals change the selection', async () => {
    const user = await createTestUser()
    const post = await createTestPost({ user })
    const urlId = await createTestUrlWithHostname()
    const [relation] = await upsertEntityRelation(user, relatedUrl, post, [{ id: urlId }], {
      vote: false,
    })
    if (!relation?.id) throw new Error('Expected relation')
    const target = createEntityRelationElectionTarget(relation.id, relatedUrl.table_name)
    expect(await primedUrlIds(post.id)).toEqual([])

    // A vote recount makes the URL positive.
    await insertTestEntityRelationVote({
      relationTable: relatedUrl.table_name,
      relationId: relation.id,
      subjectId: post.id,
      userId: user.id,
      score: 1,
    })
    await updateEntityRelationElectionVoteStatsFromPrimary(target)
    expect(await primedUrlIds(post.id)).toEqual([urlId])

    await softDeleteEntityRelation(user, relatedUrl, post, [{ id: urlId }])
    expect(await primedUrlIds(post.id)).toEqual([])
  })

  it('evicts for writers that capture no publication change', async () => {
    const user = await createTestUser()
    const post = await createTestPost({ user })
    const urlId = await createTestUrlWithHostname()
    const [relation] = await upsertEntityRelation(user, relatedUrl, post, [{ id: urlId }], {
      vote: false,
    })
    if (!relation?.id) throw new Error('Expected relation')
    await insertTestEntityRelationVote({
      relationTable: relatedUrl.table_name,
      relationId: relation.id,
      subjectId: post.id,
      userId: user.id,
      score: 1,
    })
    await updateEntityRelationElectionVoteStatsFromPrimary(
      createEntityRelationElectionTarget(relation.id, relatedUrl.table_name),
    )
    expect(await primedUrlIds(post.id)).toEqual([urlId])

    await softDeleteEntityRelation(user, relatedUrl, post, [{ id: urlId }], {
      capturePublication: false,
    })
    expect(await primedUrlIds(post.id)).toEqual([])
  })

  it('follows a link post whose URL is edited', async () => {
    await webRiskConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(webRiskConfig, { enabled: false }))
    const user = await createTestUser()
    const [first, second] = await Promise.all([
      createTestUrlWithHostname(),
      createTestUrlWithHostname(),
    ])
    const post = await createTestPost({ user, url_id: first, post_type: 'link' })
    expect(await primedUrlIds(post.id)).toEqual([first])

    await updatePost(user, post, { url_id: second })

    expect(await primedUrlIds(post.id)).toEqual([second])
  })
})

describe('GET /api/v1/posts/:idOrSlug author bio', () => {
  async function seedAuthoredPost() {
    const author = await createTestUser()
    await updateProfileMarkdown(author.id, 'First bio')
    const slug = `bio-${author.id}`
    const postId = await insertTestPost({
      title: 'Bio post',
      slug,
      createdById: author.id,
      markdown: 'Body',
    })
    return { author, postId }
  }

  async function bioHtml(postId: string): Promise<string | undefined> {
    const response = await createRequest().get(`/api/v1/posts/${postId}`).expect(200)
    return response.body.author_aside?.about_html
  }

  const primeAuthor = (authorId: string) =>
    primeRead(caches.users_public, authorId, () => getUserPublicByAnyCachedBatch([authorId]))

  it('shows an edited bio on the next read', async () => {
    const { author, postId } = await seedAuthoredPost()
    await primeAuthor(author.id)
    expect(await bioHtml(postId)).toContain('First bio')

    await updateProfileMarkdown(author.id, 'Second bio')

    expect(await bioHtml(postId)).toContain('Second bio')
  })

  it('drops a deleted account from the entry the bio is read from', async () => {
    const { author } = await seedAuthoredPost()
    const cachedBio = async () => (await getUserPublicByAnyCachedBatch([author.id]))[0]?.markdown
    await primeAuthor(author.id)
    expect(await cachedBio()).toBe('First bio')

    const account = await getPrivateUserByAny(author.id, { readOnly: false })
    await deleteUser(account, account!)

    expect(await cachedBio()).toBeUndefined()
  })
})
