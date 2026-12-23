import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestUserDirect,
  insertTestFediverseInstanceExtension,
  insertTestTopic,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { primeValkeyCache } from '@voucha/test-helpers/prime-valkey-cache'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { caches } from '@services/entity-cache/caches'
import { TOPIC_MERGE_SUBTYPE_TABLES } from '@services/topics/merge-reference-inventory'
import type { TopicMergeOperationRow } from '@services/topics/merge-operation-types'
import { processTopicMergeReferenceStagePage } from '@services/topics/merge-stage-reference'
import { getTopicByAny } from '@services/topics/get'
import { classifyCreatedFediverseInstance } from './classify-created-instance.mts'
import { createInstanceFromHostname } from './create-instance.mts'
import { getPublicFediverseInstanceAttributesCachedBatch } from './public-attributes.mts'

/** The cached attributes, leaving the entry in place for the next write to evict. */
async function primed(topicId: string) {
  const read = () => getPublicFediverseInstanceAttributesCachedBatch([topicId])
  await primeValkeyCache(caches.fediverse_instances, topicId, read)
  const [attributes] = await read()
  return attributes
}

async function seedTopic() {
  const user = await createTestUserDirect()
  const slug = `fediverse-cache-${crypto.randomUUID()}`
  return insertTestTopic({
    name: slug,
    slug,
    createdById: user.id,
    topicType: 'fediverse_instance',
  })
}

async function seedInstance(software: string) {
  const topicId = await seedTopic()
  await insertTestFediverseInstanceExtension({ topicId, software })
  return topicId
}

/** Runs the one merge step that writes the subtype table, in its own committed transaction. */
async function runSubtypeStage(
  stage: 'subtype_create' | 'subtype_delete',
  sourceId: string,
  destinationId: string,
) {
  const operation = {
    id: crypto.randomUUID(),
    stage,
    stage_table_position: TOPIC_MERGE_SUBTYPE_TABLES.indexOf('fediverse_instance_topics'),
    source_topic_id: sourceId,
    destination_topic_id: destinationId,
  } as TopicMergeOperationRow
  await using query = await beginTransaction()
  await processTopicMergeReferenceStagePage(query, operation, 10)
  await query.commit()
}

describe('public fediverse instance attributes cache', () => {
  it('holds only public columns and serves them without a statement', async () => {
    const topicId = await seedTopic()
    await insertTestFediverseInstanceExtension({ topicId, software: 'mastodon' })

    expect(await primed(topicId)).toEqual({
      software: 'mastodon',
      protocol: null,
      nodeinfo_software_version: null,
      total_users: null,
      monthly_active_users: null,
      is_open_for_registrations: null,
    })
    expect(
      await captureScopedTestQueries(() =>
        getPublicFediverseInstanceAttributesCachedBatch([topicId]),
      ),
    ).toEqual([])
  })

  it('follows a classification', async () => {
    const user = await createTestUserDirect()
    const hostname = `fedi-cache-${crypto.randomUUID()}.example.com`
    const { topic_id: topicId } = await createInstanceFromHostname(user, WEB_PROVENANCE, hostname)
    const topic = await getTopicByAny(topicId, { readOnly: false })
    expect(await primed(topicId)).toMatchObject({ software: null })

    await classifyCreatedFediverseInstance(topicId, topic!.hostname!.id, async () => ({
      status: 'ok',
      metadata: {
        software: 'lemmy',
        protocol: 'activitypub',
        nodeinfo_software_version: '1.0.0',
        total_users: 10,
        monthly_active_users: 5,
        is_open_for_registrations: true,
        nodeinfo_raw: {},
      },
    }))

    expect(await primed(topicId)).toMatchObject({ software: 'lemmy', total_users: 10 })
  })

  it('follows a topic merge that copies and then deletes the row', async () => {
    const [sourceId, destinationId] = [await seedTopic(), await seedTopic()]
    await insertTestFediverseInstanceExtension({ topicId: sourceId, software: 'peertube' })
    expect(await primed(destinationId)).toBeNull()

    await runSubtypeStage('subtype_create', sourceId, destinationId)
    expect(await primed(destinationId)).toMatchObject({ software: 'peertube' })
    expect(await primed(sourceId)).toMatchObject({ software: 'peertube' })

    await runSubtypeStage('subtype_delete', sourceId, destinationId)
    expect(await primed(sourceId)).toBeNull()
  })
})

describe('getPublicFediverseInstanceAttributesCachedBatch', () => {
  it('returns empty array for empty input', async () => {
    expect(await getPublicFediverseInstanceAttributesCachedBatch([])).toEqual([])
  })

  it('fetches multiple extension rows by topic ID, preserving input order', async () => {
    const topicIdA = await seedInstance('mastodon')
    const topicIdB = await seedInstance('peertube')

    const results = await getPublicFediverseInstanceAttributesCachedBatch([topicIdB, topicIdA])

    expect(results).toHaveLength(2)
    expect(results[0]?.software).toBe('peertube')
    expect(results[1]?.software).toBe('mastodon')
  })

  it('returns null for topics with no extension row while preserving order', async () => {
    const bareTopicId = await seedTopic()
    const topicId = await seedInstance('lemmy')

    const results = await getPublicFediverseInstanceAttributesCachedBatch([bareTopicId, topicId])

    expect(results).toHaveLength(2)
    expect(results[0]).toBeNull()
    expect(results[1]?.software).toBe('lemmy')
  })

  it('throws for invalid topic IDs', async () => {
    await expect(getPublicFediverseInstanceAttributesCachedBatch(['not-a-uuid'])).rejects.toThrow(
      'Invalid topic ID',
    )
  })
})
