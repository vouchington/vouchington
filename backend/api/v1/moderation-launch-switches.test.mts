import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestModerationQueueClaim,
  insertTestModerationReport,
  insertTestPendingCommunityPostReview,
  insertTestPost,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { featureFlagsConfig } from '@services/feature-flags/config'
import { createRequest } from '@voucha/test-helpers/api/server'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { background } from '@queues/background/queues'
import { enqueueReportIntegrityCheck } from '@services/moderation-reports/integrity'
import { attachEnabledPostClaims } from '../../services/moderation-claims/enabled.mts'
import { processBackfillReportIntegrity } from '../../workers/vote-aggregation/processors/report-integrity.mts'

describe('moderation launch switches at their default', () => {
  async function signIn() {
    const administrator = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(administrator)
    return request
  }

  it('answers 404 for the transparency route', async () => {
    const request = await signIn()
    await request.get('/api/v1/moderation-transparency?range=7d').expect(404)
  })

  it('answers 404 for the report claim routes', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const reportId = await insertTestModerationReport({
      reporterUserId: (await createTestUser()).id,
      entityType: 'user',
      entityId: (await createTestUser()).id,
      communityId: community.id,
    })
    const request = createRequest()
    await request.authenticateAs(owner)
    const path = `/api/v1/communities/${community.id}/reports/${reportId}/claim`

    await request.put(path).expect(404)
    await request.delete(path).expect(404)
  })

  it('answers 404 for claim routes and reads stored claims as unclaimed', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    const postId = await insertTestPost({
      title: 'Claimed post',
      slug: `claimed-post-${randomUUID()}`,
      createdById: owner.id,
      markdown: 'body',
    })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: owner.id,
      role: 'owner',
    })
    await insertTestPendingCommunityPostReview({
      communityId: community.id,
      postId,
      submittedById: owner.id,
    })
    await insertTestModerationQueueClaim({
      communityId: community.id,
      postId: postId,
      claimedById: owner.id,
    })
    const request = createRequest()
    await request.authenticateAs(owner)
    const path = `/api/v1/communities/${community.id}/posts/${postId}/claim`

    await request.put(path).expect(404)
    await request.delete(path).expect(404)
    await expect(attachEnabledPostClaims([{ id: postId }])).resolves.toEqual([
      { id: postId, claim: null },
    ])

    const restore = overrideDynamicConfigFieldsForTest(featureFlagsConfig, {
      moderationQueueClaims: true,
    })
    try {
      await expect(attachEnabledPostClaims([{ id: postId }])).resolves.toMatchObject([
        { claim: { claimed_by_id: owner.id } },
      ])
      await request.delete(path).expect(204)
    } finally {
      restore()
    }
  })

  it('answers 404 for the community transparency route', async () => {
    const owner = await createTestUser({ administrator: true })
    const community = await insertTestCommunity({ createdById: owner.id })
    const request = createRequest()
    await request.authenticateAs(owner)

    await request
      .get(`/api/v1/communities/${community.id}/moderation-transparency?range=7d`)
      .expect(404)
  })

  it('refuses an operator backfill that would scan nothing', async () => {
    const request = await signIn()
    await request.post('/api/v1/mq/backfills/backfill_report_integrity/runs').expect(409)
  })

  it('backfills no report-integrity checks', async () => {
    await expect(processBackfillReportIntegrity({})).resolves.toEqual({ enqueued: 0 })
  })
})

const checkOf = (entityId: string) =>
  expect.arrayContaining([expect.objectContaining({ entityId })])
const addedData = (add: { mock: { calls: unknown[][] } }) => add.mock.calls.map(call => call[1])

describe('report-integrity detection on a new report', () => {
  afterEach(() => vi.restoreAllMocks())

  it('enqueues no check while detection is off', async () => {
    const add = vi.spyOn(background, 'add')
    const entityId = randomUUID()

    await enqueueReportIntegrityCheck('user', entityId)

    expect(addedData(add)).not.toEqual(checkOf(entityId))
  })
})

describe('report-integrity detection switched on', () => {
  useFeatureFlags('reportIntegrityDetection')
  afterEach(() => vi.restoreAllMocks())

  it('reports a failed enqueue without rejecting the report that asked for it', async () => {
    vi.spyOn(background, 'add').mockRejectedValue(new Error('queue unavailable'))

    await expect(enqueueReportIntegrityCheck('user', randomUUID())).resolves.toBeUndefined()
  })

  it('enqueues the check', async () => {
    const add = vi.spyOn(background, 'add')
    const entityId = randomUUID()

    await enqueueReportIntegrityCheck('user', entityId)

    expect(addedData(add)).toEqual(checkOf(entityId))
  })
})
