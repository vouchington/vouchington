import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  getTestPostProofHold,
  hardDeleteTestPostWithProofHold,
  insertTestReleasedPostProofHold,
  listTestPostProofHoldIds,
} from '@voucha/test-helpers/post-proof-hold-retention'
import { dataRetentionConfig, getLegalRecordRetentionWindows } from './config.mts'
import { cleanupLegalRecords } from './cleanup-legal-records.mts'

async function makePost() {
  const [author, admin] = await Promise.all([
    createTestUser(),
    createTestUser({ administrator: true }),
  ])
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `hold-retention-${crypto.randomUUID()}`,
    postType: 'discussion',
    title: 'Hold retention',
    markdown: 'Evidence',
  })
  return { author, admin, postId }
}

describe('post proof legal hold retention', () => {
  it('requires a case reference and keeps the released audit record when its post is deleted', async () => {
    const { author, admin, postId } = await makePost()
    const adminRequest = createRequest()
    const authorRequest = createRequest()
    await Promise.all([adminRequest.authenticateAs(admin), authorRequest.authenticateAs(author)])
    const path = `/api/v1/posts/${postId}/proof/hold`
    await adminRequest.post(path).send({}).expect(422)
    await adminRequest.post(path).send({ caseReference: '   ' }).expect(422)
    await adminRequest.post(path).send({ caseReference: ' Matter 42 ' }).expect(204)
    const [holdId] = await listTestPostProofHoldIds(postId)
    expect(holdId).toBeTruthy()
    await adminRequest.post(path).send({ caseReference: 'Other matter' }).expect(409)
    await authorRequest.delete(`/api/v1/posts/${postId}`).expect(409)
    await adminRequest.delete(path).expect(204)
    await authorRequest.delete(`/api/v1/posts/${postId}`).expect(204)
    const hold = await getTestPostProofHold(holdId!)
    expect(hold).toMatchObject({
      post_id: postId,
      case_reference: 'Matter 42',
      placed_by_id: admin.id,
      released_by_id: admin.id,
    })
    expect(hold?.released_at).toBeInstanceOf(Date)
    await hardDeleteTestPostWithProofHold(postId)
    expect(await getTestPostProofHold(holdId!)).toMatchObject({
      post_id: postId,
      case_reference: 'Matter 42',
    })
  })

  it('expires only released records beyond the independent configured window and respects the page cap', async () => {
    const { admin, postId } = await makePost()
    const now = new Date()
    const yearsAgo = (years: number) =>
      new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()))
    const old = await insertTestReleasedPostProofHold(postId, admin.id, yearsAgo(8))
    const recent = await insertTestReleasedPostProofHold(postId, admin.id, yearsAgo(6))
    expect(getLegalRecordRetentionWindows().postProofHoldMonths).toBe(84)
    const limits = { batchSize: 1, maxBatches: 1 }
    expect(await cleanupLegalRecords(limits, now, [old, recent])).toContainEqual({
      family: 'post_proof_legal_hold',
      scanned: 1,
      deleted: 1,
      hasMore: true,
    })
    expect(await getTestPostProofHold(old)).toBeNull()
    expect(await getTestPostProofHold(recent)).not.toBeNull()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
        post_proof_hold_retention_months: 60,
      }),
    )
    await cleanupLegalRecords(limits, now, [recent])
    expect(await getTestPostProofHold(recent)).toBeNull()
  })
})
