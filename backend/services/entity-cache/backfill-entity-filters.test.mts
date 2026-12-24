import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { normalizeKey } from '@ts-shared/utils/strings'
import {
  createTestUser,
  deleteTestCommunity,
  deleteTestPost,
  insertTestCommunity,
  insertTestPost,
  insertTestTopic,
  mergeTopicForTest,
  softDeleteTopic,
  softDeleteUser,
  createTestRssFeedItemWithUrl,
  insertTestRssFeedDirect,
} from '@voucha/test-helpers'
import { softDeleteTestRssFeedItem } from '@voucha/test-helpers/entities/url-ranking'
import { insertTopicAliasForTest } from '@voucha/test-helpers/sql-topics'
import {
  readBloomTestPageSize,
  recordedBloomKeys,
  withRecordedBloomRebuild,
} from '@voucha/test-helpers/bloom-rebuild-recording'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  rejectPostgresReadForTest,
  rejectPostgresWriteForTest,
} from '@voucha/test-helpers/injected-failures'
import {
  backfillCommunitiesBloomFilter,
  backfillPostsBloomFilter,
  backfillRssFeedItemsBloomFilter,
  backfillTopicsBloomFilter,
  backfillUsersBloomFilter,
} from './backfill-entity-filters.mts'
import { entityBloomReadyKey, type EntityBloomFilterType } from './bloom-filter-repair.mts'
import { entityCacheWorkConfig } from './work-limits.mts'

/** The keys a rebuild must write, one entry per write, and keys it must leave out. */
type Expected = { keys: string[]; excluded: string[] }

const rebuilds: Record<EntityBloomFilterType, () => Promise<void>> = {
  posts: backfillPostsBloomFilter,
  topics: backfillTopicsBloomFilter,
  users: backfillUsersBloomFilter,
  communities: backfillCommunitiesBloomFilter,
  rss_feed_items: backfillRssFeedItemsBloomFilter,
}

/** The first page query of each rebuild, which the failure test lets through once. */
const firstPageStatements: Record<EntityBloomFilterType, string> = {
  posts: 'readPostBloomKeyPage',
  topics: 'readTopicBloomKeyPage',
  users: 'readUserBloomKeyPage',
  communities: 'readCommunityBloomKeyPage',
  rss_feed_items: 'readRssFeedItemBloomKeyPage',
}

/** Unique values of these can move to another row, which a lagging replica's pages can miss. */
const primaryTypes = new Set<EntityBloomFilterType>(['topics', 'users', 'communities'])

const pageStatements: [EntityBloomFilterType, string][] = [
  ...(Object.entries(firstPageStatements) as [EntityBloomFilterType, string][]),
  ['posts', 'readPostSlugBloomKeyPage'],
  ['topics', 'readMergedTopicBloomKeyPage'],
  ['topics', 'readTopicAliasBloomKeyPage'],
]

function rejectPages(
  entityType: EntityBloomFilterType,
  statement: string,
  matchesValues?: (values: readonly unknown[]) => boolean,
): () => void {
  const error = new Error('page failed')
  return primaryTypes.has(entityType)
    ? rejectPostgresWriteForTest(statement, error, matchesValues)
    : rejectPostgresReadForTest(statement, error, undefined, matchesValues)
}

const BEFORE_FIRST_ID = '00000000-0000-0000-0000-000000000000'
const entityTypes = Object.keys(rebuilds) as EntityBloomFilterType[]

async function seedPosts(createdById: string): Promise<Expected> {
  const rows = []
  for (let index = 0; index < 4; index++) {
    const slug = `bloom-page-post-${randomUUID()}`
    const id = await insertTestPost({ title: slug, slug, createdById, markdown: slug })
    rows.push({ id, slug })
  }
  const [deleted, ...active] = rows
  await deleteTestPost(deleted!.id)
  return {
    // A slug stays reserved, and in the filter, after its post is deleted.
    keys: [...active.map(row => row.id), ...rows.map(row => row.slug)],
    excluded: [deleted!.id],
  }
}

async function seedTopics(createdById: string): Promise<Expected> {
  const rows = []
  for (let index = 0; index < 6; index++) {
    const token = randomUUID()
    const name = `Bloom Page Topic ${token}`
    const slug = `bloom-page-topic-${token}`
    const id = await insertTestTopic({ name, slug, createdById })
    await insertTopicAliasForTest(id, slug)
    rows.push({ id, slug, name: normalizeKey(name) })
  }
  // Three merged sources under two destinations, so their pages cross a destination boundary.
  const [first, second, third, deleted, ...active] = rows
  const merged = [first!, second!, third!]
  for (const [index, source] of merged.entries())
    await mergeTopicForTest(source.id, active[index % 2]!.id, createdById)
  await softDeleteTopic(deleted!.id, createdById)
  return {
    keys: [
      ...active.flatMap(row => [row.id, row.slug, row.name]),
      ...merged.flatMap(row => [row.id, row.name]),
      // Every alias, whatever happened to its topic; this is how a merged slug stays.
      ...rows.map(row => row.slug),
    ],
    excluded: [deleted!.id, deleted!.name],
  }
}

async function seedUsers(): Promise<Expected> {
  const users = []
  for (let index = 0; index < 4; index++) users.push(await createTestUser())
  const [deleted, ...active] = users
  await softDeleteUser(deleted!.id)
  return {
    keys: active.flatMap(user => [user.id, normalizeKey(user.username!)]),
    excluded: [deleted!.id, normalizeKey(deleted!.username!)],
  }
}

async function seedCommunities(createdById: string): Promise<Expected> {
  const communities = []
  for (let index = 0; index < 4; index++)
    communities.push(await insertTestCommunity({ createdById }))
  const [deleted, ...active] = communities
  await deleteTestCommunity({ communityId: deleted!.id, deletedById: createdById })
  return {
    keys: active.flatMap(community => [community.id, community.slug]),
    excluded: [deleted!.id, deleted!.slug],
  }
}

async function seedRssFeedItems(): Promise<Expected> {
  const feed = await insertTestRssFeedDirect({})
  const ids = []
  for (let index = 0; index < 4; index++) ids.push(await createTestRssFeedItemWithUrl(feed.id))
  const [deleted, ...active] = ids.map(item => item.id)
  await softDeleteTestRssFeedItem(deleted!)
  return { keys: active, excluded: [deleted!] }
}

describe('entity Bloom rebuild pages', () => {
  const expected = {} as Record<EntityBloomFilterType, Expected>

  beforeAll(async () => {
    const { id } = await createTestUser()
    expected.posts = await seedPosts(id)
    expected.topics = await seedTopics(id)
    expected.users = await seedUsers()
    expected.communities = await seedCommunities(id)
    expected.rss_feed_items = await seedRssFeedItems()
  })

  function usePageSize(size: number) {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(entityCacheWorkConfig, {
        bloom_backfill_batch_size: size,
      }),
    )
  }

  it.each(entityTypes)('writes every %s key while holding no connection', async entityType => {
    const pageSize = await readBloomTestPageSize(entityType)
    usePageSize(pageSize)
    const target = { name: entityType, readyKey: entityBloomReadyKey(entityType) }
    await withRecordedBloomRebuild(target, async steps => {
      await rebuilds[entityType]()

      const { keys, excluded } = expected[entityType]
      expect(recordedBloomKeys(steps, [...new Set([...keys, ...excluded])])).toEqual(
        keys.toSorted(),
      )
      const adds = steps.filter(step => step.command === 'add')
      expect(adds.length).toBeGreaterThan(1)
      expect(steps.map(step => step.command)).toEqual([
        'reserve',
        ...adds.map(() => 'add'),
        'rename',
        'ready',
      ])
      expect(steps.map(step => step.held)).toEqual(steps.map(() => 0))
    })
  })

  it.each(entityTypes)('discards the %s build when a later page fails', async entityType => {
    usePageSize(1)
    onTestFinished(
      rejectPages(
        entityType,
        firstPageStatements[entityType],
        values => values[0] !== BEFORE_FIRST_ID,
      ),
    )
    const target = { name: entityType, readyKey: entityBloomReadyKey(entityType) }
    await withRecordedBloomRebuild(target, async steps => {
      await expect(rebuilds[entityType]()).rejects.toThrow('page failed')
      const commands = steps.map(step => step.command)
      expect(commands.slice(0, 2)).toEqual(['reserve', 'add'])
      expect(commands.at(-1)).toBe('discard')
      expect(commands).not.toContain('rename')
      expect(commands).not.toContain('ready')
    })
  })

  // Rejecting one pool fails the rebuild only if the page is read from that pool.
  it.each(pageStatements)(
    'reads %s rows of %s from the expected pool',
    async (entityType, statement) => {
      usePageSize(await readBloomTestPageSize(entityType))
      onTestFinished(rejectPages(entityType, statement))
      const target = { name: entityType, readyKey: entityBloomReadyKey(entityType) }
      await withRecordedBloomRebuild(target, async () => {
        await expect(rebuilds[entityType]()).rejects.toThrow('page failed')
      })
    },
  )
})
