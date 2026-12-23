import { describe, expect, it, onTestFinished } from 'vitest'
import '@services/elections-votes/entity-relation/register-election-vote-handler'
import '@services/urls/register-blocked-hostname-guard'
import './register-post-related-urls-guard.mts'
import { createTestPost, createTestUrlWithHostname, createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertTestEntityRelationVote } from '@voucha/test-helpers/entities/entity-relation-votes'
import { ensureValkeyCached } from '@voucha/test-helpers/valkey-cache-fill'
import { caches } from '@services/entity-cache/caches'
import { createEntityRelationElectionTarget } from '@services/elections-votes/entity-relation/target'
import { updateEntityRelationElectionVoteStatsFromPrimary } from '@services/elections-votes/entity-relation/vote-stats'
import { softDeleteEntityRelation } from '@services/entity-relations/delete'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { upsertEntityRelation } from '@services/entity-relations/upsert'
import { getHackerNewsUrlIdsByPostIds } from '@services/urls/hacker-news-post-urls'
import { webRiskConfig } from '@services/web-risk/config'
import { updatePost } from './update.mts'

const relatedUrl = getEntityRelationMetadataOrThrow({
  subjectType: 'post',
  predicate: 'related',
  objectType: 'url',
})

/** Reads the shared entry, leaving it cached so the next write has something to evict. */
async function primedUrlIds(postId: string): Promise<string[]> {
  const read = async () => (await getHackerNewsUrlIdsByPostIds([postId]))[postId] ?? []
  const cache = caches.post_hacker_news_urls
  // An eviction leaves a marker that refuses refills for a while; drop it to cache again.
  await caches.users_private.getClient().del([`cache:${cache.prefix}:invalidation:{${postId}}`])
  await ensureValkeyCached(cache, postId, read)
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
