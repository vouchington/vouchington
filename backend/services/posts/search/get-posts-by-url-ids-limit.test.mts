import { it, expect, describe } from 'vitest'
import { getPostIdsByUrlIds } from './get-posts-by-url-ids.mts'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestUrl } from '@voucha/test-helpers/entities/urls'
import { insertTestUrlHostname } from '@voucha/test-helpers/entities/url-hostnames'
import { createEntityRelationWithElection } from '@voucha/test-helpers/entities/dispatch'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { postsWorkConfig } from '../work-limits.mts'

describe('get-posts-by-url-ids limit', () => {
  it('fills the limit with older visible posts behind newer hidden ones', async () => {
    const author = await createTestUser()
    const viewer = await createTestUser()
    const suffix = crypto.randomUUID()
    const hostname = `hidden-posts-${suffix}.com`
    const hostnameId = await insertTestUrlHostname({ hostname })
    const [relationUrlId, linkUrlId] = await Promise.all([
      insertTestUrl({ url: `https://${hostname}/relation`, hostnameId }),
      insertTestUrl({ url: `https://${hostname}/link`, hostnameId }),
    ])
    const createdAt = Date.now() - 10_000
    // Indexes 0-1 are visible; the newer 2-4 wait for approval and are hidden.
    const seed = (urlId?: string) =>
      Promise.all(
        Array.from({ length: 5 }, (_, index) =>
          insertTestPost({
            title: `Hidden posts ${suffix}`,
            slug: `hidden-posts-${suffix}-${urlId ? 'link' : 'relation'}-${index}`,
            createdById: author.id,
            markdown: '',
            postType: urlId ? 'link' : 'discussion',
            urlId,
            createdAt: new Date(createdAt + index),
            clearanceStatus: index < 2 ? 'approved' : 'pending',
          }),
        ),
      )
    const [relationIds, linkIds] = await Promise.all([seed(), seed(linkUrlId)])
    for (const postId of relationIds)
      await createEntityRelationWithElection(postId, relationUrlId, author.id, 1)

    await postsWorkConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, { max_posts_per_url: 2 })
    try {
      for (const currentUser of [null, viewer]) {
        const result = await getPostIdsByUrlIds(currentUser, [relationUrlId, linkUrlId])
        expect(result[relationUrlId]).toEqual([relationIds[1], relationIds[0]])
        expect(result[linkUrlId]).toEqual([linkIds[1], linkIds[0]])
      }
    } finally {
      restore()
    }
  })

  it('applies one limit across link and related posts of a URL and its canonical URL', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID()
    const hostname = `merged-limit-${suffix}.com`
    const hostnameId = await insertTestUrlHostname({ hostname })
    const canonicalUrlId = await insertTestUrl({ url: `https://${hostname}/original`, hostnameId })
    const aliasUrlId = await insertTestUrl({
      url: `https://${hostname}/alias`,
      hostnameId,
      canonicalUrlId,
    })
    const createdAt = Date.now() - 10_000
    // Ages interleave the four sources, so no single source holds the alias URL's newest two.
    const sources = [
      { urlId: canonicalUrlId, link: true },
      { urlId: aliasUrlId, link: true },
      { urlId: canonicalUrlId, link: false },
      { urlId: aliasUrlId, link: false },
    ]
    const postIds = await Promise.all(
      Array.from({ length: 12 }, (_, index) => {
        const { urlId, link } = sources[index % sources.length]!
        return insertTestPost({
          title: `Merged limit ${suffix}`,
          slug: `merged-limit-${suffix}-${index}`,
          createdById: user.id,
          markdown: '',
          postType: link ? 'link' : 'discussion',
          urlId: link ? urlId : undefined,
          createdAt: new Date(createdAt + index),
        })
      }),
    )
    for (const [index, postId] of postIds.entries()) {
      const { urlId, link } = sources[index % sources.length]!
      if (!link) await createEntityRelationWithElection(postId, urlId, user.id, 1)
    }

    await postsWorkConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, { max_posts_per_url: 2 })
    try {
      // The repeated input id must not repeat or displace posts.
      const result = await getPostIdsByUrlIds(null, [aliasUrlId, canonicalUrlId, aliasUrlId])
      expect(result[aliasUrlId]).toEqual([postIds[11], postIds[10]])
      expect(result[canonicalUrlId]).toEqual([postIds[10], postIds[8]])
    } finally {
      restore()
    }
  })

  it('gives each requested alias of one canonical URL the full list', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID()
    const hostname = `shared-canonical-${suffix}.com`
    const hostnameId = await insertTestUrlHostname({ hostname })
    const canonicalUrlId = await insertTestUrl({ url: `https://${hostname}/original`, hostnameId })
    const aliasUrlIds = await Promise.all(
      ['first', 'second'].map(name =>
        insertTestUrl({ url: `https://${hostname}/${name}`, hostnameId, canonicalUrlId }),
      ),
    )
    const createdAt = Date.now() - 10_000
    // Even indexes are link posts and odd ones related posts, so the list takes both sources.
    const postIds = await Promise.all(
      Array.from({ length: 4 }, (_, index) =>
        insertTestPost({
          title: `Shared canonical ${suffix}`,
          slug: `shared-canonical-${suffix}-${index}`,
          createdById: user.id,
          markdown: '',
          postType: index % 2 === 0 ? 'link' : 'discussion',
          urlId: index % 2 === 0 ? canonicalUrlId : undefined,
          createdAt: new Date(createdAt + index),
        }),
      ),
    )
    for (const postId of [postIds[1]!, postIds[3]!])
      await createEntityRelationWithElection(postId, canonicalUrlId, user.id, 1)

    await postsWorkConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, { max_posts_per_url: 2 })
    try {
      const result = await getPostIdsByUrlIds(null, aliasUrlIds)
      for (const aliasUrlId of aliasUrlIds)
        expect(result[aliasUrlId]).toEqual([postIds[3], postIds[2]])
    } finally {
      restore()
    }
  })
})
