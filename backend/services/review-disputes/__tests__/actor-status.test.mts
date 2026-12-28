import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestPost,
  insertTestPostReview,
  insertTestReviewDispute,
  insertTestTopic,
  softDeleteUser,
} from '@voucha/test-helpers'
import { getReviewDisputeById, listDisputesForPost, listReviewDisputes } from '../get.mts'

async function makeDispute(options: { noUsername?: boolean; softDelete?: boolean } = {}) {
  const creator = await createTestUser()
  const reviewer = await createTestUser()
  const claimant = await createTestUser({ noUsername: options.noUsername })
  const suffix = crypto.randomUUID().slice(0, 8)
  const topicId = await insertTestTopic({
    name: `Dispute Actor Topic ${suffix}`,
    slug: `dispute-actor-topic-${suffix}`,
    createdById: creator.id,
  })
  const postId = await insertTestPost({
    title: `Dispute Actor Review ${suffix}`,
    slug: `dispute-actor-review-${suffix}`,
    createdById: reviewer.id,
    markdown: 'Review text.',
    postType: 'review',
  })
  await insertTestPostReview(postId, topicId, 2)
  const disputeId = await insertTestReviewDispute({
    postId,
    topicId,
    disputantUserId: claimant.id,
    claimText: `Dispute actor claim ${suffix}`,
  })
  if (options.softDelete) await softDeleteUser(claimant.id)
  return { claimant, postId, disputeId }
}

describe('review dispute actor deletion status', () => {
  it('sets disputant.is_deleted to false for named active disputants', async () => {
    const { claimant, postId, disputeId } = await makeDispute()
    const detail = await getReviewDisputeById(disputeId)
    expect(detail?.staff_context?.disputant).toMatchObject({
      id: claimant.id,
      username: claimant.username,
      is_deleted: false,
    })
    const list = await listReviewDisputes({ disputantUserId: claimant.id })
    expect(list.disputes.find(row => row.id === disputeId)?.disputant).toMatchObject({
      id: claimant.id,
      username: claimant.username,
      is_deleted: false,
    })
    const forPost = await listDisputesForPost(postId)
    expect(forPost.find(row => row.id === disputeId)?.staff_context?.disputant).toMatchObject({
      id: claimant.id,
      is_deleted: false,
    })
  })

  it('sets disputant.is_deleted to false for unnamed active disputants', async () => {
    const { claimant, postId, disputeId } = await makeDispute({ noUsername: true })
    const detail = await getReviewDisputeById(disputeId)
    expect(detail?.staff_context?.disputant).toMatchObject({
      id: claimant.id,
      username: null,
      verified_display_name: null,
      is_deleted: false,
    })
    const list = await listReviewDisputes({ disputantUserId: claimant.id })
    expect(list.disputes.find(row => row.id === disputeId)?.disputant).toMatchObject({
      id: claimant.id,
      username: null,
      verified_display_name: null,
      is_deleted: false,
    })
    const forPost = await listDisputesForPost(postId)
    expect(forPost.find(row => row.id === disputeId)?.staff_context?.disputant).toMatchObject({
      id: claimant.id,
      username: null,
      is_deleted: false,
    })
  })

  it('sets disputant.is_deleted to true for soft-deleted disputants', async () => {
    const { claimant, postId, disputeId } = await makeDispute({ softDelete: true })
    const detail = await getReviewDisputeById(disputeId)
    expect(detail?.staff_context?.disputant).toMatchObject({
      id: claimant.id,
      username: null,
      verified_display_name: null,
      is_deleted: true,
    })
    const list = await listReviewDisputes({ disputantUserId: claimant.id })
    expect(list.disputes.find(row => row.id === disputeId)?.disputant).toMatchObject({
      id: claimant.id,
      username: null,
      verified_display_name: null,
      is_deleted: true,
    })
    const forPost = await listDisputesForPost(postId)
    expect(forPost.find(row => row.id === disputeId)?.staff_context?.disputant).toMatchObject({
      id: claimant.id,
      username: null,
      is_deleted: true,
    })
  })
})
