import { expireEvalCases, repairEvalCaseSources } from './deletion.mts'
import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import {
  insertLateEvalCase,
  softDeleteEvalSources,
  ageDeletedEvalCase,
  withEvalCaseTransaction,
  readStoredEvalCase,
} from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { deleteTestUrlRankingItems } from '../../test-helpers/entities/url-ranking-batches.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { addEvalCase } from './cases.mts'
import { createEvalSet } from './sets.mts'
import { getEvalCaseForRun, getEvalCasesForRun } from './case-reads.mts'
import { evalConfig } from './config.mts'

describe('eval case migration', () => {
  it('expires a case inserted after soft deletion using the original deletion time', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        global_enabled: true,
        expiry_batch_size: 1,
      }),
    )
    const admin = await createTestUser({ administrator: true })
    const { classifierId, postId } = await createClassifierFixture()
    const setId = await createEvalSet(admin.id, {
      classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    await withEvalCaseTransaction(async query => {
      const late = await insertLateEvalCase(query, setId, postId)
      expect((await readStoredEvalCase(late.id, query))?.fixture).toMatchObject({
        source_deleted_at: null,
      })
      expect(await getEvalCasesForRun(setId, [late.id], 'platform', query)).toEqual([])
      expect(await repairEvalCaseSources(query)).toBe(late.id)
      expect((await readStoredEvalCase(late.older, query))?.fixture).toMatchObject({
        source_deleted_at: null,
      })
      const row = await readStoredEvalCase(late.id, query)
      expect(new Date((row!.fixture as { source_deleted_at: string }).source_deleted_at)).toEqual(
        late.deletedAt,
      )
      expect(await getEvalCasesForRun(setId, [late.id], 'platform', query)).toEqual([])
      await expireEvalCases(query, setId)
      expect(await readStoredEvalCase(late.id, query)).toBeUndefined()
      expect(await repairEvalCaseSources(query)).toBe(late.older)
      expect(await repairEvalCaseSources(query)).toBeNull()
      expect((await readStoredEvalCase(late.newer, query))?.fixture).toMatchObject({
        source_deleted_at: null,
      })
    })
  })

  it('detaches both source foreign keys on purge without erasing the retained inputs', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const fixture = await createClassifierFixture()
    const evalSetId = await createEvalSet(admin.id, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    const options = { evalSetId, priority: 'medium', required: false, expectedLabels: [] } as const
    const post = await addEvalCase(admin.id, {
      ...options,
      source: { kind: 'post', id: fixture.postId },
    })
    const item = await addEvalCase(admin.id, {
      ...options,
      source: { kind: 'rss', id: fixture.rssFeedItemId },
    })
    const priorPost = await getEvalCaseForRun(evalSetId, post, 'platform')
    const priorItem = await getEvalCaseForRun(evalSetId, item, 'platform')
    const deletedAt = await softDeleteEvalSources(fixture.postId, fixture.rssFeedItemId)
    expect((await readStoredEvalCase(post))?.fixture).toMatchObject({ source_deleted_at: null })
    expect((await readStoredEvalCase(item))?.fixture).toMatchObject({ source_deleted_at: null })
    await fixture.deletePost()
    await deleteTestUrlRankingItems([fixture.rssFeedItemId])
    expect((await readStoredEvalCase(post))?.fixture).toMatchObject({
      source_post_id: null,
      source_deleted_at: expect.any(String),
    })
    expect((await readStoredEvalCase(item))?.fixture).toMatchObject({
      source_rss_feed_item_id: null,
      source_deleted_at: expect.any(String),
    })
    const stamped = await Promise.all([post, item].map(id => readStoredEvalCase(id)))
    expect(
      stamped.map(
        row => new Date((row!.fixture as { source_deleted_at: string }).source_deleted_at),
      ),
    ).toEqual([deletedAt, deletedAt])
    expect(await getEvalCaseForRun(evalSetId, post, 'platform')).toEqual(priorPost)
    expect(await getEvalCaseForRun(evalSetId, item, 'platform')).toEqual(priorItem)
    const otherSet = await createEvalSet(admin.id, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    const other = await createClassifierFixture()
    const foreign = await addEvalCase(admin.id, {
      ...options,
      evalSetId: otherSet,
      source: { kind: 'post', id: other.postId },
    })
    await withEvalCaseTransaction(async query => {
      await ageDeletedEvalCase(query, foreign, 100)
      await ageDeletedEvalCase(query, post, 95)
      await ageDeletedEvalCase(query, item, 93)
      onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { expiry_batch_size: 1 }))
      await expireEvalCases(query, evalSetId)
      expect(await readStoredEvalCase(post, query)).toBeUndefined()
      expect(await readStoredEvalCase(item, query)).toBeDefined()
      await expireEvalCases(query, evalSetId)
      expect(await readStoredEvalCase(item, query)).toBeUndefined()
      expect(await readStoredEvalCase(foreign, query)).toBeDefined()
    })
  })
})
