import { expireEvalCases } from './deletion.mts'
import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import {
  ageDeletedEvalCase,
  readStoredEvalCase,
} from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { deleteTestUrlRankingItems } from '../../test-helpers/entities/url-ranking-batches.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { addEvalCase } from './cases.mts'
import { createEvalSet } from './sets.mts'
import { getEvalCaseForRun } from './case-reads.mts'
import { evalConfig } from './config.mts'

describe('eval case migration', () => {
  it('detaches both source foreign keys on purge without erasing the retained inputs', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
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
    expect(await getEvalCaseForRun(evalSetId, post, 'platform')).toEqual(priorPost)
    expect(await getEvalCaseForRun(evalSetId, item, 'platform')).toEqual(priorItem)
    await ageDeletedEvalCase(post, 95)
    await ageDeletedEvalCase(item, 93)
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { expiry_batch_size: 1 }))
    expect(await expireEvalCases()).toBe(1)
    expect(await readStoredEvalCase(post)).toBeUndefined()
    expect(await readStoredEvalCase(item)).toBeDefined()
    await expireEvalCases()
    expect(await readStoredEvalCase(item)).toBeUndefined()
  })
})
