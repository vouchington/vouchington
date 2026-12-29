import { describe, expect, it } from 'vitest'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  approveTestPost,
  createTestTopic,
  createTestUserWithAge,
  insertTestPost,
} from '@voucha/test-helpers'
import { getAnonymousCacheGeneration } from '@services/entity-cache/anonymous-cache-generation'
import { TOPIC_RELATION_PREVIEWS_ANON_CACHE } from '@services/entity-cache/anonymous-search-prefixes'
import { serializeSearchCacheKey } from '@services/entity-cache/search-cache'
import { SEARCH_CACHE_TTL_SECONDS } from '@services/entity-cache/search-cache-ttl'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { upsertEntityRelation } from '@services/entity-relations'
import { refreshEntityRelationVoteStatsById } from '@services/elections-votes/entity-relation/refresh-stats'
import { getTopicRelationPreviews } from '@services/topics/relation-previews'
import { entityRelationViewerFor } from '@services/users'

describe('anonymous topic relation preview snapshots', () => {
  it('keeps FAQ content and authorship in one public snapshot across private and anonymous edits', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const topic = await createTestTopic({ user: author })
    const [toPrivate, toAnonymous] = await Promise.all(
      ['Public FAQ', 'Named FAQ'].map(title =>
        insertTestPost({
          title,
          slug: `faq-${crypto.randomUUID()}`,
          createdById: author.id,
          markdown: 'FAQ',
        }),
      ),
    )
    const faq = await upsertEntityRelation(
      author,
      getEntityRelationMetadataOrThrow({
        subjectType: 'topic',
        predicate: 'faq',
        objectType: 'post',
      }),
      topic,
      [{ id: toPrivate! }, { id: toAnonymous! }],
    )
    await Promise.all(faq.map(row => refreshEntityRelationVoteStatsById(row.id!)))
    const privateRelation = faq.find(row => row.object_id === toPrivate)!.id!
    const anonymousRelation = faq.find(row => row.object_id === toAnonymous)!.id!
    const reader = createRequest()
    const editor = createRequest()
    await editor.authenticateAs(author)
    const path = `/api/v1/topics/${topic.id}/relation-previews`
    const generation = await getAnonymousCacheGeneration()
    const first = await reader.get(path).expect(200)
    const original = first.body.faq.entity_relations
    expect(original[privateRelation].object_data.title).toBe('Public FAQ')
    expect(original[anonymousRelation]).toMatchObject({
      created_by_id: author.id,
      object_data: { title: 'Named FAQ' },
    })
    const sections = await getTopicRelationPreviews(entityRelationViewerFor(null), {
      id: topic.id,
      topic_type: 'topic',
    })
    await editor
      .patch(`/api/v1/posts/${toPrivate}`)
      .send({
        privacy: 'private',
        broadcast: 'users',
        title: 'Private FAQ edit',
      })
      .expect(200)
    await editor
      .patch(`/api/v1/posts/${toAnonymous}`)
      .send({
        is_anonymous: true,
        title: 'Anonymous FAQ edit',
      })
      .expect(200)
    await Promise.all([approveTestPost(toPrivate!), approveTestPost(toAnonymous!)])
    const owner = await editor.get(path).expect(200)
    expect(owner.body.faq.entity_relations[privateRelation].object_data.title).toBe(
      'Private FAQ edit',
    )

    const warm = await reader.get(path).expect(200)
    const currentGeneration = await getAnonymousCacheGeneration()

    // Expire only this topic's snapshot, without changing the shared legal generation.
    const cache = new ValkeyCache<string>({
      adminClearExclusion: 'Test probe only',
      prefix: TOPIC_RELATION_PREVIEWS_ANON_CACHE,
      ttlSeconds: SEARCH_CACHE_TTL_SECONDS,
    })
    await cache.delete(
      serializeSearchCacheKey({
        generation: currentGeneration,
        options: { topicType: 'topic', sections: sections.map(page => page.parsed) },
      }),
    )
    const cold = await reader.get(path).expect(200)
    expect(cold.body.faq.results).toEqual([
      { __entity_type: 'entity_relation', id: anonymousRelation },
    ])
    expect(cold.body.faq.entity_relations[privateRelation]).toBeUndefined()
    expect(cold.body.faq.entity_relation_elections[privateRelation]).toBeUndefined()
    expect(cold.body.faq.entity_relations[anonymousRelation]).toMatchObject({
      created_by_id: null,
      object_data: { title: 'Anonymous FAQ edit' },
    })
    // A concurrent legal removal may expire the snapshot. Both snapshots must pair the
    // visible titles with their own authorship masks, never a private edit or a mixed row.
    const allowed =
      generation === currentGeneration ? [original] : [original, cold.body.faq.entity_relations]
    expect(allowed).toContainEqual(warm.body.faq.entity_relations)
  })
})
