import { EMBEDDING_TABLES } from '@services/embeddings/config'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { updateReconciliationRows } from './reconcile-existing-writes.mts'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import { randomBytes, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  HIGHEST_POST_ID,
  beginTransaction,
  createTestBatch,
  createTestUserDirect,
  getTopicEmbeddingReference,
  insertTestEmbeddings,
  insertTestTopic,
  lockTopicEmbeddingRowForTest,
  makeRandomEmbedding,
  setTopicDeletedForEmbeddingTest,
  setTopicEmbeddingContentSha256,
} from '@voucha/test-helpers'
import {
  decodeScopedUuidCursor,
  decodeUuidCursor,
  encodeScopedUuidCursor,
  isSimpleCursor,
} from '@modules/pagination'
import { encodeUuidCursorBefore } from '@voucha/test-helpers/modules/pagination/uuid-cursors'
import { copyExistingEmbeddings } from './reconcile-existing.mts'

describe('copyExistingEmbeddings', () => {
  it('copies candidates using each batch entity’s table, foreign key and eligibility', async () => {
    const keys = { posts: 'post_id', topics: 'topic_id', rss_feed_items: 'rss_feed_item_id' }
    await using query = await beginTransaction()
    for (const table of EMBEDDING_TABLES) {
      if (table === 'crawl_chunks') continue
      const ids = [randomUUID(), randomUUID()]
      const writes = await captureScopedTestQueries(() =>
        updateReconciliationRows(table, ids, { query }),
      )
      expect(writes).toHaveLength(1)
      const { text, values } = writes[0]!
      expect(text).toContain(`UPDATE ${table} AS entity`)
      expect(text).toContain(`e.${keys[table]} = entity.id`)
      expect(text).toContain('entity.deleted_at IS NULL')
      expect(text.includes('entity.merged_into_topic_id IS NULL')).toBe(table === 'topics')
      expect(values).toEqual([ids])
    }
  })

  it('rejects unsupported entities and unsafe page sizes before scanning', async () => {
    await expect(copyExistingEmbeddings('images' as 'topics')).rejects.toThrow(
      'Invalid table name: images',
    )
    for (const limit of [0, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(copyExistingEmbeddings('topics', { limit })).rejects.toThrow(
        'Invalid embedding reconciliation page size',
      )
    }
  })

  it('returns an empty bounded page after the greatest UUID cursor', async () => {
    await expect(
      copyExistingEmbeddings('topics', {
        after: encodeScopedUuidCursor(HIGHEST_POST_ID, 'embedding-reconciliation:topics:id-asc'),
        limit: 1,
      }),
    ).resolves.toEqual({ updatedIds: [], scannedCount: 0, nextCursor: null })
  })

  it('advances one dirty candidate at a time across misses, deletion, and active batches', async () => {
    const user = await createTestUserDirect()
    const suffix = randomUUID().slice(0, 8)
    const makeTopic = (name: string) =>
      insertTestTopic({
        name: `${name} ${suffix}`,
        slug: `${name.toLowerCase()}-${suffix}`,
        createdById: user.id,
      })
    const miss = await makeTopic('Miss')
    const deleted = await makeTopic('Deleted')
    const batchLocked = await makeTopic('BatchLocked')
    const reusable = await makeTopic('Reusable')
    const hashes = [miss, deleted, batchLocked, reusable].map(() => randomBytes(32))
    await Promise.all(
      [miss, deleted, batchLocked, reusable].map((id, index) =>
        setTopicEmbeddingContentSha256(id, hashes[index]!),
      ),
    )
    await insertTestEmbeddings(
      [deleted, batchLocked, reusable].map((_, index) => ({
        content_sha256: hashes[index + 1]!,
        embedding: makeRandomEmbedding(),
      })),
    )
    await setTopicDeletedForEmbeddingTest(deleted)
    await createTestBatch({ entityIds: [batchLocked], jobType: 'topics' })

    const scope = 'embedding-reconciliation:topics:id-asc'
    const cursorBefore = (id: string) => {
      const before = decodeUuidCursor(encodeUuidCursorBefore(id), isSimpleCursor, 'Invalid cursor')
      return encodeScopedUuidCursor(before.id, scope)
    }
    for (const id of [miss, deleted, batchLocked, reusable]) {
      const after = cursorBefore(id)
      const result = await copyExistingEmbeddings('topics', { after, limit: 1 })
      expect(result.scannedCount).toBe(1)
      expect(result.nextCursor).not.toBeNull()
      expect(decodeScopedUuidCursor(result.nextCursor!, scope, 'Invalid cursor').id).toBe(id)
      expect(result.updatedIds).toEqual(id === reusable ? [id] : [])
    }
  })

  it('rejects a cursor from another entity and an empty cursor', async () => {
    await expect(copyExistingEmbeddings('topics', { after: '' })).rejects.toThrow(
      'Invalid embedding reconciliation cursor',
    )
    await expect(
      copyExistingEmbeddings('topics', {
        after: encodeScopedUuidCursor(randomUUID(), 'embedding-reconciliation:posts:id-asc'),
      }),
    ).rejects.toThrow('Invalid embedding reconciliation cursor')
  })

  it('copies each eligible embedding once across competing runs', async () => {
    const user = await createTestUserDirect()
    const suffix = randomUUID().slice(0, 8)
    const boundaryTopicId = await insertTestTopic({
      name: `Copy Existing Boundary ${suffix}`,
      slug: `copy-existing-boundary-${suffix}`,
      createdById: user.id,
    })
    const lockedTopicId = await insertTestTopic({
      name: `Copy Existing Locked ${suffix}`,
      slug: `copy-existing-locked-${suffix}`,
      createdById: user.id,
    })
    const copiedTopicId = await insertTestTopic({
      name: `Copy Existing Unlocked ${suffix}`,
      slug: `copy-existing-unlocked-${suffix}`,
      createdById: user.id,
    })
    const lockedContentSha256 = randomBytes(32)
    const copiedContentSha256 = randomBytes(32)
    await setTopicEmbeddingContentSha256(lockedTopicId, lockedContentSha256)
    await setTopicEmbeddingContentSha256(copiedTopicId, copiedContentSha256)
    await insertTestEmbeddings([
      {
        content_sha256: lockedContentSha256,
        embedding: makeRandomEmbedding(),
      },
      {
        content_sha256: copiedContentSha256,
        embedding: makeRandomEmbedding(),
      },
    ])

    await using query = await beginTransaction()

    await lockTopicEmbeddingRowForTest(query, lockedTopicId)

    const options = {
      after: encodeScopedUuidCursor(boundaryTopicId, 'embedding-reconciliation:topics:id-asc'),
      ids: [lockedTopicId, copiedTopicId],
    }
    const copies = Promise.all([
      copyExistingEmbeddings('topics', options),
      copyExistingEmbeddings('topics', options),
    ])
    try {
      await waitForBlockedTestWriters(query, '/* copyExistingEmbeddings */', 2)
    } finally {
      await query.commit()
      await copies
    }
    expect((await copies).flatMap(page => page.updatedIds).toSorted()).toEqual(
      [lockedTopicId, copiedTopicId].toSorted(),
    )
    await expect(getTopicEmbeddingReference(lockedTopicId)).resolves.toMatchObject({
      gemini_embedding_2_content_sha256: lockedContentSha256,
      gemini_embedding_2_embedding_created_at: expect.any(Date),
    })
    await expect(getTopicEmbeddingReference(copiedTopicId)).resolves.toMatchObject({
      gemini_embedding_2_content_sha256: copiedContentSha256,
      gemini_embedding_2_embedding_created_at: expect.any(Date),
    })
  })

  it('copies a matching cached embedding onto a topic', async () => {
    const user = await createTestUserDirect()
    const suffix = randomUUID().slice(0, 8)
    const boundaryTopicId = await insertTestTopic({
      name: `Copy Existing Boundary Lock ${suffix}`,
      slug: `copy-existing-boundary-lock-${suffix}`,
      createdById: user.id,
    })
    const topicId = await insertTestTopic({
      name: `Copy Existing Lock ${suffix}`,
      slug: `copy-existing-lock-${suffix}`,
      createdById: user.id,
    })
    const contentSha256 = randomBytes(32)
    await setTopicEmbeddingContentSha256(topicId, contentSha256)
    await insertTestEmbeddings([
      {
        content_sha256: contentSha256,
        embedding: makeRandomEmbedding(),
      },
    ])

    await expect(
      copyExistingEmbeddings('topics', {
        after: encodeScopedUuidCursor(boundaryTopicId, 'embedding-reconciliation:topics:id-asc'),
      }),
    ).resolves.toMatchObject({
      updatedIds: expect.arrayContaining([topicId]),
    })
    await expect(getTopicEmbeddingReference(topicId)).resolves.toMatchObject({
      gemini_embedding_2_content_sha256: contentSha256,
    })
  })
})
