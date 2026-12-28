import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestPost,
  insertTestPostReview,
  insertTestReviewDispute,
  insertTestTopic,
  softDeleteUser,
} from '@voucha/test-helpers'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import { createTopicClaim } from '@services/topic-claims/create'
import { adminVerifyTopicClaim } from '@services/topic-claims/admin-verify'
import { runWithCredentialRequestContext } from '@modules/request-client-info'
import { getRegisteredToolByName } from '@voucha/mcp/registry/index'

const MCP_ORIGIN = {
  interface: 'mcp' as const,
  credential: 'api_key' as const,
  client: null,
  oauthClientId: null,
}

async function makeDispute(options: { noUsername?: boolean; softDelete?: boolean } = {}) {
  const admin = await createTestUser({ administrator: true })
  const claimant = await createTestPlusMcpCaller({ noUsername: options.noUsername })
  const reviewer = await createTestPlusMcpCaller()
  const outsider = await createTestPlusMcpCaller()
  const suffix = crypto.randomUUID().slice(0, 8)
  const topicId = await insertTestTopic({
    name: `MCP Dispute Actor Topic ${suffix}`,
    slug: `mcp-dispute-actor-topic-${suffix}`,
    createdById: admin.id,
  })
  const postId = await insertTestPost({
    title: `MCP Dispute Actor Review ${suffix}`,
    slug: `mcp-dispute-actor-review-${suffix}`,
    createdById: reviewer.id,
    markdown: 'Review text.',
    postType: 'review',
  })
  await insertTestPostReview(postId, topicId, 1)
  const disputeId = await insertTestReviewDispute({
    postId,
    topicId,
    disputantUserId: claimant.id,
    claimText: `MCP dispute actor claim ${suffix}`,
  })
  if (options.softDelete) await softDeleteUser(claimant.id)
  return { admin, claimant, reviewer, outsider, postId, topicId, disputeId }
}

describe('review dispute actor is_deleted viewer matrix (MCP)', () => {
  it('returns is_deleted inside staff_context.disputant for admin get_review_dispute', async () => {
    const tool = getRegisteredToolByName('read_review_dispute')!
    for (const [, options, expectedDeleted] of [
      ['named', {}, false],
      ['unnamed', { noUsername: true }, false],
      ['deleted', { softDelete: true }, true],
    ] as const) {
      const fixture = await makeDispute(options)
      const result = (await runWithCredentialRequestContext(MCP_ORIGIN, () =>
        tool.function(fixture.admin)({ option: 'get', arguments: { id: fixture.disputeId } }),
      )) as { dispute: { staff_context: { disputant: Record<string, unknown> } } }
      expect(result.dispute.staff_context.disputant).toMatchObject({
        id: fixture.claimant.id,
        is_deleted: expectedDeleted,
      })
    }
  })

  it('omits disputant, staff_context, and is_deleted for non-staff user MCP dispute tools', async () => {
    const fixture = await makeDispute({ noUsername: true })
    const scopes = ['disputes:read'] as const

    const got = await callStructuredMcpTool(
      fixture.claimant,
      'read_my_review_disputes',
      optionArgs('get', { dispute_id: fixture.disputeId }),
      scopes,
    )
    const listed = await callStructuredMcpTool(
      fixture.claimant,
      'read_my_review_disputes',
      optionArgs('list', {}),
      scopes,
    )
    for (const payload of [got, listed]) {
      const json = JSON.stringify(payload)
      expect(json).not.toContain('"is_deleted"')
      expect(json).not.toContain('"disputant"')
      expect(json).not.toContain('"staff_context"')
    }

    for (const viewer of [fixture.reviewer, fixture.outsider]) {
      const readMyTool = getRegisteredToolByName('read_my_review_disputes')!
      await expect(
        runWithCredentialRequestContext(MCP_ORIGIN, () =>
          readMyTool.function(viewer)(optionArgs('get', { dispute_id: fixture.disputeId })),
        ),
      ).rejects.toMatchObject({ status: 403 })
      const otherList = await callStructuredMcpTool(
        viewer,
        'read_my_review_disputes',
        optionArgs('list', {}),
        scopes,
      )
      const disputes = otherList.disputes as Array<{ id: string }>
      expect(disputes.some(row => row.id === fixture.disputeId)).toBe(false)
    }
  })

  it('omits disputant, staff_context, and is_deleted from create_review_dispute', async () => {
    const admin = await createTestUser({ administrator: true })
    const claimant = await createTestPlusMcpCaller({ noUsername: true })
    const reviewer = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const topicId = await insertTestTopic({
      name: `MCP Create Dispute Topic ${suffix}`,
      slug: `mcp-create-dispute-topic-${suffix}`,
      createdById: admin.id,
    })
    const { claim } = await createTopicClaim(claimant.id, {
      topicId,
      claimedRole: 'Issuer',
      evidence: '',
    })
    await adminVerifyTopicClaim(admin.id, claim.id)
    const postId = await insertTestPost({
      title: `MCP Create Dispute Review ${suffix}`,
      slug: `mcp-create-dispute-review-${suffix}`,
      createdById: reviewer.id,
      markdown: 'Review text.',
      postType: 'review',
    })
    await insertTestPostReview(postId, topicId, 1)

    const created = await callStructuredMcpTool(
      claimant,
      'create_review_dispute',
      {
        idempotency_key: crypto.randomUUID(),
        post_id: postId,
        reason: 'other',
        claim_text: 'Checking MCP projection',
      },
      ['disputes:read', 'disputes:write'],
    )
    const json = JSON.stringify(created)
    expect(json).not.toContain('"is_deleted"')
    expect(json).not.toContain('"disputant"')
    expect(json).not.toContain('"staff_context"')
  })
})
