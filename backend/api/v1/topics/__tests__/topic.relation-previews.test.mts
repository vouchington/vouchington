import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { v7 } from 'uuid'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  countCapturedQueriesByAnnotation,
  createTestTopic,
  createTestUserWithAge,
  insertTestCrawl,
  insertTestPost,
  insertTestTopic,
  withCapturedTestQueries,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestUrlWithHostname } from '@voucha/test-helpers/entities/urls'
import {
  insertEntityRelation,
  setTestEntityRelationIdAndScore,
  updateTestEntityRelationCreatedAt,
} from '@voucha/test-helpers/entities/entity-relations'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { getAnonymousCacheGeneration } from '@services/entity-cache/anonymous-cache-generation'
import { invalidate } from '@services/entity-cache/invalidate'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { upsertEntityRelation } from '@services/entity-relations'
import { refreshEntityRelationVoteStatsById } from '@services/elections-votes/entity-relation/refresh-stats'
import { paginationConfig } from '@services/pagination/config'
import { getTopicRelationPreviews } from '@services/topics/relation-previews'
import { entityRelationViewerFor } from '@services/users'

describe('topic relation previews', () => {
  it('resumes tied best scores and timestamps in descending object ID order', async () => {
    const topic = await createTestTopic()
    const targets = await Promise.all(Array.from({ length: 4 }, () => createTestTopic()))
    const objectIds = targets.map(target => target.id).toSorted()
    const table = 'relation__topic__category__topic'
    const createdAt = new Date()
    for (const objectId of objectIds) {
      await insertEntityRelation(table, topic.id, objectId)
      await setTestEntityRelationIdAndScore(table, topic.id, objectId, v7(), 3)
      await updateTestEntityRelationCreatedAt(table, topic.id, objectId, createdAt)
    }

    const restore = overrideDynamicConfigFieldsForTest(paginationConfig, { anonymous_max_limit: 2 })
    onTestFinished(restore)
    const request = createRequest()
    const preview = await request.get(`/api/v1/topics/${topic.id}/relation-previews`).expect(200)
    const first = preview.body.category
    expect(first.results).toHaveLength(2)
    expect(first.page_info.has_next_page).toBe(true)
    const next = await request
      .get(`/api/v1/entity-relations/topic/${topic.id}/category/topic`)
      .query({ positiveNetVoteScore: true, sort: 'best', after: first.page_info.end_cursor })
      .expect(200)
    expect(next.body.page_info.has_next_page).toBe(false)
    const ids = [first, next.body].flatMap(page =>
      page.results.map(({ id }: { id: string }) => page.entity_relations[id].object_id),
    )
    expect(ids).toEqual(objectIds.toReversed())
  })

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
    const topic = { id: topicId, topic_type: 'topic' }
    const readPublic = () => getTopicRelationPreviews(entityRelationViewerFor(null), topic)
    const generation = await getAnonymousCacheGeneration()
    const restore = overrideDynamicConfigFieldsForTest(paginationConfig, { anonymous_max_limit: 1 })
    try {
      const preview = await settleCacheFills(() =>
        request.get(`/api/v1/topics/${slug}/relation-previews`).expect(200),
      )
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
      const warm = await withCapturedTestQueries(readPublic)
      const unchanged = generation === (await getAnonymousCacheGeneration())
      expect(
        countCapturedQueriesByAnnotation(warm.queries, 'getTopicRelationPreviews'),
      ).toBeLessThanOrEqual(unchanged ? 0 : 1)
      const category = warm.result.find(page => page.parsed.predicate === 'category')!
      expect(category.relations).toHaveLength(1)
      expect(category.relations[0]!.created_at).toBeInstanceOf(Date)
      const byId = await request.get(`/api/v1/topics/${topicId}/relation-previews`).expect(200)
      expect(byId.body).toEqual(preview.body)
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
    const larger = await withCapturedTestQueries(readPublic)
    expect(countCapturedQueriesByAnnotation(larger.queries, 'getTopicRelationPreviews')).toBe(1)
    expect(
      larger.result.find(page => page.parsed.predicate === 'category')!.relations,
    ).toHaveLength(2)
    await request.authenticateAs(author)
    const signedIn = await request.get(`/api/v1/topics/${topicId}/relation-previews`).expect(200)
    const fresh = await withCapturedTestQueries(() =>
      getTopicRelationPreviews(entityRelationViewerFor(author), topic),
    )
    expect(countCapturedQueriesByAnnotation(fresh.queries, 'getTopicRelationPreviews')).toBe(1)
    expect(signedIn.headers['cache-control']).toBe('private, no-store')
    const original = await request
      .get(`/api/v1/entity-relations/topic/${topicId}/faq/post`)
      .query({ positiveNetVoteScore: true, sort: 'best' })
      .expect(200)
    expect(signedIn.body.faq.results).toHaveLength(2)
    expect(signedIn.body.faq.election_votes[faq[0]!.id!].choice).toBe('confirm')
    expect(signedIn.body.faq).toEqual(original.body)
    const anonymousAgain = await createRequest()
      .get(`/api/v1/topics/${topicId}/relation-previews`)
      .expect(200)
    expect(anonymousAgain.body.faq).toEqual(
      expect.objectContaining({ results: [{ __entity_type: 'entity_relation', id: faq[0]!.id }] }),
    )
    expect(anonymousAgain.body.faq.election_votes).toBeUndefined()
  })

  it('refreshes election sidecars by table even when the same id appears in two cached sections', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const [topic, target] = await Promise.all([
      createTestTopic({ user: author }),
      createTestTopic({ user: author }),
    ])
    const id = v7()
    const category = 'relation__topic__category__topic'
    const related = 'relation__topic__related__topic'
    for (const [table, score] of [
      [category, 3],
      [related, 7],
    ] as const) {
      await insertEntityRelation(table, topic.id, target.id)
      await setTestEntityRelationIdAndScore(table, topic.id, target.id, id, score)
    }
    const request = createRequest()
    const path = `/api/v1/topics/${topic.id}/relation-previews`
    const first = await settleCacheFills(() => request.get(path).expect(200))
    expect(first.body.category.entity_relation_elections[id].votes_score_net).toBe(3)
    expect(first.body.related.entity_relation_elections[id].votes_score_net).toBe(7)

    await setTestEntityRelationIdAndScore(category, topic.id, target.id, id, 30)
    await setTestEntityRelationIdAndScore(related, topic.id, target.id, id, 70)
    await invalidate.entity_relation_elections({ entityRelationId: id, relationTable: category })
    const second = await request.get(path).expect(200)
    expect(second.body.category.entity_relation_elections[id].votes_score_net).toBe(30)
    expect(second.body.category.entity_relations[id].votes_score_net).toBe(30)
    expect(second.body.related.entity_relation_elections[id].votes_score_net).toBe(7)
    expect(second.body.related.entity_relations[id].votes_score_net).toBe(7)
  })

  it('decorates cached crawl images with the current delivery origin on every read', async () => {
    const topic = await createTestTopic()
    const urlId = await createTestUrlWithHostname()
    await insertTestCrawl({
      urlId,
      statusCode: 200,
      markdown: 'Topic landing page',
      title: 'Landing page',
      metaTags: { 'og:image': 'https://example.com/image.jpg' },
    })
    const table = 'relation__topic__landing_page__url'
    const id = v7()
    await insertEntityRelation(table, topic.id, urlId)
    await setTestEntityRelationIdAndScore(table, topic.id, urlId, id, 3)
    const request = createRequest()
    const path = `/api/v1/topics/${topic.id}/relation-previews`
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    for (const origin of ['https://first.example.com', 'https://second.example.com']) {
      vi.stubEnv('IMAGE_ORIGIN', origin)
      const response = await request.get(path).expect(200)
      const image =
        response.body.landing_page.entity_relations[id].object_data.latest_crawl.image_url
      expect(new URL(image).origin).toBe(origin)
      expect(new URL(image).pathname).toMatch(/^\/sideload\//)
    }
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
