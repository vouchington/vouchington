import { entityRelationMetadatum } from '@voucha/types/entities/entity-relations-metadata'
import { topicMergeRelationScratchNames } from '@voucha/types/entities/topic-merge-relation-scratch'
import { randomBytes, randomUUID } from 'node:crypto'
import {
  beginTransaction,
  createTestTopic,
  createTestUser,
  insertEntityRelation,
  insertTestPost,
  insertTestRssFeed,
  insertTestRssFeedItem,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import {
  insertTestRetainedIdentityRoot,
  insertTestRetainedRelationIdentity,
} from '@voucha/test-helpers/entities/retained-identities'
import {
  insertTestTopicMergeOperation,
  insertTestTopicMergeRelationMapping,
} from '@voucha/test-helpers/entities/topic-merge-relations'
import { beforeAll, describe, expect, it } from 'vitest'
import { relationElectionTables, relationReferences } from './merge-relations.mts'
import {
  topicMergeRelationWorkTables,
  type TopicMergeRelationTable,
  type TopicMergeRelationWorkItem,
} from './merge-relation-page-types.mts'
import { relationQueries } from './merge-relation-queries.mts'

const elected = (Object.keys(relationReferences) as TopicMergeRelationTable[]).filter(table =>
  relationElectionTables.has(table),
)

describe('elected relation merge queries', () => {
  let requesterId: string
  let sourceId: string
  let otherTopicId: string
  let spareTopicIds: string[]
  let entities: Record<'post' | 'rss_feed_item' | 'topic' | 'url' | 'user', string[]>

  beforeAll(async () => {
    const creator = await createTestUser()
    requesterId = creator.id
    const createTopicId = async () => (await createTestTopic({ user: creator })).id
    const createPostId = () =>
      insertTestPost({
        title: `Merge query ${randomUUID()}`,
        slug: `merge-query-${randomUUID()}`,
        createdById: creator.id,
        markdown: 'test',
      })
    const hostnameId = await insertTestUrlHostname({ hostname: `${randomUUID()}.example.com` })
    const feedTopicId = await createTopicId()
    const rssFeedId = await insertTestRssFeed({ topicId: feedTopicId, title: 'Merge query feed' })
    const createUrlId = () =>
      insertTestUrl({ url: `https://${randomUUID()}.example.com/`, hostnameId })
    const three = <Result,>(create: () => Promise<Result>) =>
      Promise.all([create(), create(), create()])
    const [post, rssFeedItem, topic, url, user, spares] = await Promise.all([
      three(createPostId),
      three(async () =>
        insertTestRssFeedItem({
          rssFeedId,
          urlId: await createUrlId(),
          guid: randomUUID(),
          itemData: {},
          contentSha256: randomBytes(32),
        }),
      ),
      three(createTopicId),
      three(createUrlId),
      three(async () => (await createTestUser()).id),
      Promise.all([createTopicId(), createTopicId(), createTopicId(), createTopicId()]),
    ])
    entities = { post, rss_feed_item: rssFeedItem, topic, url, user }
    ;[sourceId, otherTopicId] = spares
    spareTopicIds = spares.slice(2)
  })

  it('pairs every elected relation with its generated scratch tables', () => {
    const expected = elected.map(table => {
      const metadata = entityRelationMetadatum.find(item => item.table_name === table)!
      const { mappings, owners } = topicMergeRelationScratchNames(metadata)
      const columns: readonly string[] = relationReferences[table]
      const endpoint =
        columns.length === 2 ? 'both' : columns.includes('subject_id') ? 'subject' : 'object'
      return { work: mappings, owners, endpoint }
    })
    expect(elected.map(table => topicMergeRelationWorkTables(table))).toEqual(expected)
  })

  it.each(elected)('reads and cleans only the owned rows of %s', async table => {
    const metadata = entityRelationMetadatum.find(item => item.table_name === table)!
    const sql = relationQueries(table)
    // Expected endpoints come from the relation's own entity types, object side first.
    const columns = (['object_id', 'subject_id'] as const).filter(
      column => metadata[column === 'subject_id' ? 'subject_type' : 'object_type'] === 'topic',
    )
    expect(sql.sources).toHaveLength(columns.length)

    await using transaction = await beginTransaction()
    const ownedTopic = sourceId
    const unrelatedTopic = otherTopicId
    for (const [index, column] of columns.entries()) {
      const otherColumn = column === 'subject_id' ? 'object_id' : 'subject_id'
      const otherType = metadata[column === 'subject_id' ? 'object_type' : 'subject_type']
      const others = entities[otherType as keyof typeof entities].toSorted()
      const insert = (topic: string, other: string) =>
        insertEntityRelation(
          table,
          column === 'subject_id' ? topic : other,
          column === 'subject_id' ? other : topic,
          { query: transaction },
        )
      for (const other of others.toReversed()) await insert(ownedTopic, other)
      await insert(unrelatedTopic, others[0]!)

      const page = async (cursor: string | null) =>
        (await sql.sources[index]!(transaction, [ownedTopic, cursor, 2])).rows
      const row = (other: string) => ({ [column]: ownedTopic, [otherColumn]: other })
      expect(await page(null)).toEqual([row(others[0]!), row(others[1]!)])
      expect(await page(others[0]!)).toEqual([row(others[1]!), row(others[2]!)])
      expect(await page(others[2]!)).toEqual([])
    }

    const family = metadata.subject_type as 'post' | 'rss_feed_item' | 'topic' | 'user'
    const operations: string[] = []
    for (const destinationId of [otherTopicId, spareTopicIds[0]!]) {
      const source = destinationId === otherTopicId ? sourceId : spareTopicIds[1]!
      operations.push(
        await insertTestTopicMergeOperation(transaction, {
          sourceId: source,
          destinationId,
          requesterId,
        }),
      )
    }
    const [owned, neighbour] = operations as [string, string]
    const mappings: { operationId: string; row: TopicMergeRelationWorkItem }[] = []
    for (const [operationId, priority] of [
      [owned, 2],
      [neighbour, 1],
      [owned, 1],
    ] as const) {
      const row = {
        priority,
        old_subject_id: randomUUID(),
        old_relation_id: randomUUID(),
        next_subject_id: null,
        next_relation_id: null,
      }
      await insertTestRetainedIdentityRoot(family, row.old_subject_id, { query: transaction })
      await insertTestRetainedRelationIdentity(table, row.old_subject_id, row.old_relation_id, {
        query: transaction,
      })
      await insertTestTopicMergeRelationMapping(transaction, {
        relationTable: table,
        operationId,
        priority,
        oldSubjectId: row.old_subject_id,
        oldRelationId: row.old_relation_id,
      })
      mappings.push({ operationId, row })
    }
    const rowsOf = (operationId: string) =>
      mappings
        .filter(item => item.operationId === operationId)
        .map(item => item.row)
        .toSorted((left, right) => left.priority - right.priority)

    for (const read of [sql.parents, sql.effects]) {
      expect((await read(transaction, [owned])).rows).toEqual(rowsOf(owned))
      expect((await read(transaction, [neighbour])).rows).toEqual(rowsOf(neighbour))
    }
    expect((await sql.cleanup(transaction, [owned])).rowCount).toBe(2)
    expect((await sql.parents(transaction, [owned])).rows).toEqual([])
    expect((await sql.parents(transaction, [neighbour])).rows).toEqual(rowsOf(neighbour))
  })
})
