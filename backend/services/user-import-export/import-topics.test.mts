import { softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { relationLimitsConfig } from '@services/entity-relations/relation-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestTopic,
  createTestUser,
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
  getTopicFollowExistsForTest,
  insertTestTopic,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { importTopics } from './import-topics.mts'
import { userImportExportConfig } from './config.mts'

describe('topic import follow audits', () => {
  it('enforces the configured topic batch limit before importing', async () => {
    await userImportExportConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(userImportExportConfig, { topic_import_max_items: 1 }),
    )
    const caller = await createTestUser()
    const topic = await createTestTopic({ user: caller })
    const options = {
      assertCanCreateTopicRecommendations: async () => {},
      importAttemptId: randomUUID(),
    }

    await expect(
      importTopics(caller, WEB_PROVENANCE, [topic.name, topic.name], options),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      importTopics(caller, WEB_PROVENANCE, [topic.name], options),
    ).resolves.toMatchObject([{ status: 'followed', entity_id: topic.id }])
    await expect(getTopicFollowExistsForTest(caller.id, topic.id)).resolves.toBe(true)
  })

  it('audits only the input that caused the follow when a topic repeats', async () => {
    const caller = await createTestUser()
    const topic = await createTestTopic({ user: caller })
    const audits: Array<{ index: number; topicId?: string }> = []

    const results = await importTopics(caller, WEB_PROVENANCE, [topic.name, topic.name], {
      assertCanCreateTopicRecommendations: async () => {},
      importAttemptId: randomUUID(),
      recordImportRequests: async (_userId, rows) => {
        audits.push(...rows)
      },
    })

    expect(results.map(result => result.status)).toEqual(['followed', 'already_following'])
    expect(audits.filter(audit => audit.topicId === topic.id).map(audit => audit.index)).toEqual([
      0,
    ])
  })

  it('follows a renamed topic by its derived slug instead of recommending a duplicate', async () => {
    const caller = await createTestUser()
    const suffix = randomUUID().slice(0, 8)
    const existingId = await insertTestTopic({
      createdById: caller.id,
      name: `Chase Sapphire Preferred ${suffix}`,
      slug: `chase-sapphire-${suffix}`,
    })
    let recommendationGateCalls = 0

    const [result] = await importTopics(caller, WEB_PROVENANCE, [`Chase Sapphire ${suffix}`], {
      assertCanCreateTopicRecommendations: async () => {
        recommendationGateCalls += 1
      },
      importAttemptId: randomUUID(),
    })

    expect(result).toMatchObject({ status: 'followed', entity_id: existingId })
    expect(recommendationGateCalls).toBe(0)
    await expect(getTopicFollowExistsForTest(caller.id, existingId)).resolves.toBe(true)
  })
})

describe('topic import name matching', () => {
  it('rejects a second pending recommendation for a case variant of a long name', async () => {
    const caller = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const name = `${randomUUID()} long imported topic`
    const importName = (input: string) =>
      importTopics(caller, WEB_PROVENANCE, [input], {
        assertCanCreateTopicRecommendations: async () => {},
        importAttemptId: randomUUID(),
      })

    await expect(importName(name)).resolves.toMatchObject([{ status: 'recommendation_created' }])
    await expect(importName(name.toUpperCase())).resolves.toMatchObject([
      { status: 'error', error: 'A pending recommendation already exists for this topic' },
    ])
  })

  it('follows the exact name without following the owner of its truncated slug', async () => {
    const caller = await createTestUser()
    const prefix = randomUUID().replaceAll('-', '').padEnd(50, 'a')
    const name = `${prefix}b topic`
    const other = await insertTestTopic({
      createdById: caller.id,
      name: `Other ${prefix}`,
      slug: prefix,
    })
    const exact = await insertTestTopic({
      createdById: caller.id,
      name,
      slug: `exact-${randomUUID()}`,
    })

    const results = await importTopics(caller, WEB_PROVENANCE, [name], {
      assertCanCreateTopicRecommendations: async () => {},
      importAttemptId: randomUUID(),
    })

    expect(results).toMatchObject([{ status: 'followed', entity_id: exact }])
    await expect(getTopicFollowExistsForTest(caller.id, other)).resolves.toBe(false)
  })

  it('creates separate recommendations for new names sharing an occupied slug prefix', async () => {
    const caller = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const prefix = randomUUID().replaceAll('-', '').padEnd(50, 'a')
    const other = await insertTestTopic({
      createdById: caller.id,
      name: `Other ${prefix}`,
      slug: prefix,
    })
    const names = [`${prefix}b topic`, `${prefix}c topic`]
    const options = {
      assertCanCreateTopicRecommendations: async () => {},
      importAttemptId: randomUUID(),
    }

    const results = await importTopics(caller, WEB_PROVENANCE, names, options)

    expect(results).toEqual(
      names.map(input => ({
        input,
        status: 'recommendation_created',
        recommendation_post_id: expect.any(String),
      })),
    )
    expect(results[0].recommendation_post_id).not.toBe(results[1].recommendation_post_id)
    await expect(getTopicFollowExistsForTest(caller.id, other)).resolves.toBe(false)
    await expect(importTopics(caller, WEB_PROVENANCE, names, options)).resolves.toEqual(results)
  })

  it('follows an existing topic whose name matches although its slug differs from the derived slug', async () => {
    const caller = await createTestUser()
    const suffix = randomUUID().slice(0, 8)
    const existingId = await insertTestTopic({
      createdById: caller.id,
      name: `Sapphire Reserve ${suffix}`,
      slug: `csr-${suffix}`,
    })
    let recommendationGateCalls = 0

    const [result] = await importTopics(caller, WEB_PROVENANCE, [`SAPPHIRE reserve ${suffix}`], {
      assertCanCreateTopicRecommendations: async () => {
        recommendationGateCalls += 1
      },
      importAttemptId: randomUUID(),
    })

    expect(result).toMatchObject({ status: 'followed', entity_id: existingId })
    expect(recommendationGateCalls).toBe(0)
    await expect(getTopicFollowExistsForTest(caller.id, existingId)).resolves.toBe(true)
  })
})

describe('topic import follow errors', () => {
  it('follows valid topics when another target cannot be bookmarked', async () => {
    await relationLimitsConfig.waitForInitialization()
    // Room for both: the topic deleted mid-import still counts for admission, which ran before it.
    onTestFinished(overrideDynamicConfigFieldsForTest(relationLimitsConfig, { follow_topic: 2 }))
    const caller = await createTestUser()
    const [invalid, valid] = await Promise.all([createTestTopic(), createTestTopic()])
    const unknown = `Missing topic ${randomUUID()}`
    const names = [invalid.name, valid.name, unknown]
    const options = {
      assertCanCreateTopicRecommendations: async () => {
        // Deleted after the import looked the topic up, before the follow is written.
        await softDeleteTopic(invalid.id, caller.id)
        throw new Error('Recommendation disabled for this test')
      },
      importAttemptId: randomUUID(),
    }
    const results = await importTopics(caller, WEB_PROVENANCE, names, options)
    expect(await importTopics(caller, WEB_PROVENANCE, names, options)).toEqual(results)
    expect(results[0]).toMatchObject({ status: 'error', error: 'Topic not found' })
    expect(results[1]).toMatchObject({ status: 'followed', entity_id: valid.id })
    expect(await getTopicFollowExistsForTest(caller.id, invalid.id)).toBe(false)
    expect(await getTopicFollowExistsForTest(caller.id, valid.id)).toBe(true)
  })
  it('returns a per-item error when the follow is rejected', async () => {
    const caller = await createTestUser()
    const topic = await createTestTopic({ user: caller })

    const [result] = await importTopics(
      { ...caller, suspended_at: new Date() },
      WEB_PROVENANCE,
      [topic.name],
      {
        assertCanCreateTopicRecommendations: async () => {},
        importAttemptId: randomUUID(),
      },
    )

    expect(result).toEqual({
      input: topic.name,
      status: 'error',
      error: 'Your account has been suspended',
    })
    await expect(getTopicFollowExistsForTest(caller.id, topic.id)).resolves.toBe(false)
  })
})

describe('topic import follow capacity', () => {
  it('follows the available prefix, reports skipped inputs, and replays the result', async () => {
    await relationLimitsConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(relationLimitsConfig, { follow_topic: 1 }))
    const user = await createTestUser()
    const [first, second] = await Promise.all([createTestTopic(), createTestTopic()])
    const options = {
      assertCanCreateTopicRecommendations: async () => {},
      importAttemptId: randomUUID(),
    }
    const names = [first.name, first.name, second.name, second.name]
    const results = await importTopics(user, WEB_PROVENANCE, names, options)
    expect(results.map(result => result.status)).toEqual([
      'followed',
      'already_following',
      'skipped',
      'skipped',
    ])
    expect(results.slice(2)).toEqual([
      {
        input: second.name,
        entity_id: second.id,
        status: 'skipped',
        error_code: 'RELATION_LIMIT_REACHED',
      },
      {
        input: second.name,
        entity_id: second.id,
        status: 'skipped',
        error_code: 'RELATION_LIMIT_REACHED',
      },
    ])
    expect(await getTopicFollowExistsForTest(user.id, first.id)).toBe(true)
    expect(await getTopicFollowExistsForTest(user.id, second.id)).toBe(false)
    expect(await importTopics(user, WEB_PROVENANCE, names, options)).toEqual(results)
  })
})
