import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  beginTransaction,
  createTestTopic,
  createTestUser,
  insertTestRssFeedDirect,
  insertTestTopic,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertEntityRelation } from '@voucha/test-helpers/entities/entity-relations'
import { mergeTopicsForTest } from '@voucha/test-helpers/merge-topics'
import { caches } from '@services/entity-cache/caches'
import { invalidate } from '@services/entity-cache/invalidate'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { upsertEntityRelation } from '@services/entity-relations/upsert'
import { upsertEntityRelationsForSubjects } from '@services/entity-relations/upsert-for-subjects'
import {
  softDeleteEntityRelation,
  softDeleteEntityRelationsForSubjects,
} from '@services/entity-relations/delete'
import { disableAndHideSource } from '@services/rss-feeds/disable-and-hide-source'
import { createTopic } from '@services/topics/create'
import { getTopicByAny } from '@services/topics/get'
import { getTopicAliasRecords } from '@services/topics/get-topic-aliases'
import { getTopicHierarchyEdgesCached } from '@services/topics/hierarchy-cached'
import { topicsWorkConfig } from '@services/topics/work-limits'
import { createTopicRevision } from '@services/topic-revisions'
import { getLatestTopicContentUpdate } from '@services/topic-revisions/content-update'
import { updateUser } from '@services/users/update'
import { getPrivateUserByAny } from '@services/users/get'

const parentTable = 'relation__topic__parent__topic'
const parentRelation = getEntityRelationMetadataOrThrow({
  subjectType: 'topic',
  predicate: 'parent',
  objectType: 'topic',
})

async function seedTopic(createdById: string) {
  const suffix = randomUUID().slice(0, 12)
  return insertTestTopic({ name: `Page ${suffix}`, slug: `page-${suffix}`, createdById })
}

/** An eviction leaves a marker that refuses refills for a while; drop it to cache again. */
async function allowRefill(cache: { prefix: string }, key: string) {
  await caches.users_private.getClient().del([`cache:${cache.prefix}:invalidation:{${key}}`])
}

/**
 * Returns once a read is served from the cache. A fill is not awaited by its read, so an earlier
 * read's fill can be the one that lands; waiting for this read's own write would then hang.
 */
async function primeRead(cache: { prefix: string }, key: string, read: () => Promise<unknown>) {
  await allowRefill(cache, key)
  await vi.waitFor(async () => expect(await captureScopedTestQueries(read)).toEqual([]))
}

async function primeHierarchy(...topicIds: string[]) {
  for (const id of topicIds) {
    await primeRead(caches.topic_hierarchy, id, () => getTopicHierarchyEdgesCached(id))
  }
}

async function hierarchy(topicId: string) {
  const edges = await getTopicHierarchyEdgesCached(topicId)
  return {
    parents: edges.parent_ids,
    parentTotal: edges.parent_total,
    children: edges.child_ids,
    childTotal: edges.child_total,
  }
}

async function primeContentUpdate(topicId: string) {
  await primeRead(caches.topic_content_updates, topicId, () => getLatestTopicContentUpdate(topicId))
  return getLatestTopicContentUpdate(topicId)
}

const revise = (
  topicId: string,
  editorId: string,
  options?: Parameters<typeof createTopicRevision>[4],
) =>
  createTopicRevision(
    topicId,
    'update',
    { markdown: { before: '', after: randomUUID() } },
    editorId,
    options,
  )

describe('topic page hierarchy cache', () => {
  it('serves every viewer the same first pages without a statement of their own', async () => {
    const [admin, member] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    const [topicId, parentId, childId] = await Promise.all(
      Array.from({ length: 3 }, () => seedTopic(admin.id)),
    )
    await insertEntityRelation(parentTable, topicId!, parentId!)
    await insertEntityRelation(parentTable, childId!, topicId!)

    const anonymous = await createRequest().get(`/api/v1/topics/${topicId}`).expect(200)
    const agent = createRequest()
    await agent.authenticateAs(member)
    const signedIn = await agent.get(`/api/v1/topics/${topicId}`).expect(200)

    for (const { body } of [anonymous, signedIn]) {
      expect(body).toMatchObject({
        topic_parents: [{ id: parentId }],
        topic_parents_total_count: 1,
        topic_parents_page_info: { has_next_page: false, end_cursor: null },
        topic_children: [{ id: childId }],
        topic_children_total_count: 1,
      })
    }
    expect(signedIn.body.topic_parents_page_info).toEqual(anonymous.body.topic_parents_page_info)
  })

  it('shows both ends each relation upsert and delete', async () => {
    const admin = await createTestUser({ administrator: true })
    const [childId, parentId] = await Promise.all([seedTopic(admin.id), seedTopic(admin.id)])
    const child = { id: childId }
    const parent = { id: parentId }
    const linked = [
      { parents: [parentId], parentTotal: 1, children: [], childTotal: 0 },
      { parents: [], parentTotal: 0, children: [childId], childTotal: 1 },
    ]
    const unlinked = Array.from({ length: 2 }, () => ({
      parents: [],
      parentTotal: 0,
      children: [],
      childTotal: 0,
    }))
    const writes = [
      {
        write: () => upsertEntityRelation(admin, parentRelation, child, [parent]),
        expected: linked,
      },
      {
        write: () => softDeleteEntityRelation(admin, parentRelation, child, [parent]),
        expected: unlinked,
      },
      // The bulk paths, here reviving the soft-deleted edge and removing it again.
      {
        write: () => upsertEntityRelationsForSubjects(admin, parentRelation, [child], parent),
        expected: linked,
      },
      {
        write: () => softDeleteEntityRelationsForSubjects(admin, parentRelation, [child], parent),
        expected: unlinked,
      },
    ]

    for (const { write, expected } of writes) {
      await primeHierarchy(childId, parentId)
      await write()
      expect(await Promise.all([childId, parentId].map(hierarchy))).toEqual(expected)
    }
  })

  it('evicts after the writer commits, not before', async () => {
    const admin = await createTestUser({ administrator: true })
    const [childId, parentId] = await Promise.all([seedTopic(admin.id), seedTopic(admin.id)])
    await primeHierarchy(childId)

    await using query = await beginTransaction()
    await upsertEntityRelation(admin, parentRelation, { id: childId }, [{ id: parentId }], {
      query,
    })
    // A reader that refills before the commit, as after an expiry, caches the old edges.
    await invalidate.topic_hierarchy(childId)
    await primeHierarchy(childId)
    expect(await hierarchy(childId)).toMatchObject({ parentTotal: 0 })
    await query.commit()

    expect(await hierarchy(childId)).toMatchObject({ parents: [parentId], parentTotal: 1 })
  })

  it('moves a merged topic’s edges to the destination for every neighbor', async () => {
    const admin = await createTestUser({ administrator: true })
    const [sourceId, destinationId, parentId, childId] = await Promise.all(
      Array.from({ length: 4 }, () => seedTopic(admin.id)),
    )
    await insertEntityRelation(parentTable, sourceId!, parentId!)
    await insertEntityRelation(parentTable, childId!, sourceId!)
    await primeHierarchy(destinationId!, parentId!, childId!)

    await mergeTopicsForTest(
      admin,
      (await getTopicByAny(sourceId!))!,
      (await getTopicByAny(destinationId!))!,
    )

    expect(await hierarchy(destinationId!)).toEqual({
      parents: [parentId],
      parentTotal: 1,
      children: [childId],
      childTotal: 1,
    })
    expect(await hierarchy(parentId!)).toMatchObject({ children: [destinationId], childTotal: 1 })
    expect(await hierarchy(childId!)).toMatchObject({ parents: [destinationId], parentTotal: 1 })
  })

  it('drops a hidden source topic from its neighbors', async () => {
    const admin = await createTestUser({ administrator: true })
    const source = await createTestTopic({ user: admin, topic_type: 'rss_feed' })
    const feed = await insertTestRssFeedDirect({ topicId: source.id })
    const [parentId, childId] = await Promise.all([seedTopic(admin.id), seedTopic(admin.id)])
    await insertEntityRelation(parentTable, source.id, parentId)
    await insertEntityRelation(parentTable, childId, source.id)
    await primeHierarchy(parentId, childId)

    // One neighbor per page, so the eviction has to follow its cursor to reach both.
    const restore = overrideDynamicConfigFieldsForTest(topicsWorkConfig, {
      hierarchy_neighbor_eviction_page_size: 1,
    })
    try {
      await disableAndHideSource(feed.id)
    } finally {
      restore()
    }

    expect(await hierarchy(parentId)).toMatchObject({ children: [], childTotal: 0 })
    expect(await hierarchy(childId)).toMatchObject({ parents: [], parentTotal: 0 })
  })

  it('returns a revived topic to its neighbors', async () => {
    const admin = await createTestUser({ administrator: true })
    const slug = `revived-${randomUUID().slice(0, 12)}`
    const topic = await createTopic(admin, WEB_PROVENANCE, { name: slug, slug })
    const parentId = await seedTopic(admin.id)
    await insertEntityRelation(parentTable, topic.id, parentId)
    const alias = (await getTopicAliasRecords(topic.id)).results.find(row => row.alias === slug)!
    await softDeleteTopic(topic.id, admin.id)
    await primeHierarchy(parentId)
    expect(await hierarchy(parentId)).toMatchObject({ childTotal: 0 })

    const revived = await createTopic(admin, WEB_PROVENANCE, {
      name: slug,
      slug,
      source_topic_alias_id: alias.id,
    })

    expect(revived.id).toBe(topic.id)
    expect(await hierarchy(parentId)).toMatchObject({ children: [topic.id], childTotal: 1 })
  })
})

describe('topic content update cache', () => {
  it('caches a topic nobody has edited and shows its first revision', async () => {
    const admin = await createTestUser({ administrator: true })
    const topicId = await seedTopic(admin.id)
    expect(await primeContentUpdate(topicId)).toBeNull()

    await revise(topicId, admin.id)

    expect((await getLatestTopicContentUpdate(topicId))?.updated_by.id).toBe(admin.id)
  })

  it('shows a revision written in a transaction only after it commits', async () => {
    const [first, second] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ administrator: true }),
    ])
    const topicId = await seedTopic(first.id)
    await revise(topicId, first.id)
    expect((await primeContentUpdate(topicId))?.updated_by.id).toBe(first.id)

    await using query = await beginTransaction()
    await revise(topicId, second.id, { query })
    // A reader that refills before the commit, as after an expiry, caches the old editor.
    await invalidate.topic_content_updates(topicId)
    expect((await primeContentUpdate(topicId))?.updated_by.id).toBe(first.id)
    await query.commit()

    expect((await getLatestTopicContentUpdate(topicId))?.updated_by.id).toBe(second.id)
  })

  it('follows the editor’s own changes', async () => {
    const admin = await createTestUser({ administrator: true })
    const topicId = await seedTopic(admin.id)
    await revise(topicId, admin.id)
    await primeContentUpdate(topicId)
    const username = `editor_${randomUUID().slice(0, 8)}`

    await updateUser((await getPrivateUserByAny(admin.id))!, admin.id, { username })

    expect((await getLatestTopicContentUpdate(topicId))?.updated_by.username).toBe(username)
  })
})
