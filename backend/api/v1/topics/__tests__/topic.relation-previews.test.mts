import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestPost,
  insertTestTopic,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { upsertEntityRelation } from '@services/entity-relations'
import { refreshEntityRelationVoteStatsById } from '@services/elections-votes/entity-relation/refresh-stats'
import { paginationConfig } from '@services/pagination/config'

describe('topic relation previews', () => {
  it('keeps viewer visibility, votes, and cursors scoped to each relation type', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const createdById = author.id
    const slug = `preview-${crypto.randomUUID()}`
    const topicId = await insertTestTopic({ name: slug, slug, createdById })
    const subjects = await Promise.all(
      ['one', 'two'].map(name =>
        insertTestTopic({ name: name + slug, slug: name + slug, createdById }),
      ),
    )
    const posts = await Promise.all(
      ['public', 'private'].map(privacy =>
        insertTestPost({
          title: privacy,
          slug: privacy + slug,
          createdById,
          markdown: 'FAQ',
          ...(privacy === 'private'
            ? { privacy: 'private' as const, broadcast: 'followers' as const }
            : { isAnonymous: true }),
        }),
      ),
    )
    const categories = await upsertEntityRelation(
      author,
      getEntityRelationMetadataOrThrow({
        subjectType: 'topic',
        predicate: 'category',
        objectType: 'topic',
      }),
      { id: topicId },
      subjects.map(id => ({ id })),
    )
    const faq = await upsertEntityRelation(
      author,
      getEntityRelationMetadataOrThrow({
        subjectType: 'topic',
        predicate: 'faq',
        objectType: 'post',
      }),
      { id: topicId },
      posts.map(id => ({ id })),
    )
    await Promise.all(
      [...categories, ...faq].map(row => refreshEntityRelationVoteStatsById(row.id!)),
    )

    const request = createRequest()
    const restore = overrideDynamicConfigFieldsForTest(paginationConfig, { anonymous_max_limit: 1 })
    try {
      const preview = await request.get(`/api/v1/topics/${slug}/relation-previews`).expect(200)
      expect(preview.headers['cache-control']).toBe('public')
      expect(Object.keys(preview.body).toSorted()).toEqual([
        'category',
        'faq',
        'landing_page',
        'related',
        'terms_of_service',
      ])
      expect(preview.body.related.results).toEqual([])
      expect(preview.body.category.election_votes).toBeUndefined()
      expect(preview.body.category.results).toHaveLength(1)
      expect(preview.body.category.page_info.has_next_page).toBe(true)
      expect(preview.body.faq.page_info.has_next_page).toBe(false)
      expect(Object.values(preview.body.faq.entity_relations)).toEqual([
        expect.objectContaining({ object_id: posts[0], created_by_id: null }),
      ])
      const query = {
        positiveNetVoteScore: true,
        sort: 'best',
        after: preview.body.category.page_info.end_cursor,
      }
      const next = await request
        .get(`/api/v1/entity-relations/topic/${topicId}/category/topic`)
        .query(query)
        .expect(200)
      expect(
        new Set([...preview.body.category.results, ...next.body.results].map(item => item.id)),
      ).toEqual(new Set(categories.map(row => row.id)))
      await request
        .get(`/api/v1/entity-relations/topic/${topicId}/faq/post`)
        .query(query)
        .expect(400)
    } finally {
      restore()
    }
    await request.authenticateAs(author)
    const signedIn = await request.get(`/api/v1/topics/${topicId}/relation-previews`).expect(200)
    expect(signedIn.headers['cache-control']).toBe('private, no-store')
    const original = await request
      .get(`/api/v1/entity-relations/topic/${topicId}/faq/post`)
      .query({ positiveNetVoteScore: true, sort: 'best' })
      .expect(200)
    expect(signedIn.body.faq.results).toHaveLength(2)
    expect(signedIn.body.faq.election_votes[faq[0]!.id!].choice).toBe('confirm')
    expect(signedIn.body.faq).toEqual(original.body)
  })

  it('includes publisher types only for sources and rejects missing topics', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const slug = `source-${crypto.randomUUID()}`
    const id = await insertTestTopic({
      name: slug,
      slug,
      createdById: author.id,
      topicType: 'rss_feed',
    })
    const request = createRequest()
    const response = await request.get(`/api/v1/topics/${id}/relation-previews`).expect(200)
    expect(response.body.publisher_type.results).toEqual([])
    await request.get(`/api/v1/topics/${crypto.randomUUID()}/relation-previews`).expect(404)
  })
})
