import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestTopic, softDeleteUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  callStructuredMcpTool,
  expectMcpToolFunctionThrows,
  optionArgs,
  type McpContractCaller,
} from '@voucha/test-helpers/mcp-tool-contract'
import { encodeScopedUuidCursor } from '@modules/pagination'
import { createTopicClaim } from '../create.mts'
import { getTopicClaimById, listTopicClaimsForTopic, listTopicClaimsForUser } from '../get.mts'
import { requireTopicClaimOnTopic } from '../require-on-topic.mts'
import { submitTopicClaimForManualReview } from '../submit-for-manual-review.mts'

const caller = (user: Awaited<ReturnType<typeof createTestUser>>): McpContractCaller => ({
  ...user,
  membership_plan: null,
})

describe('topic claim claimant deletion status', () => {
  it('distinguishes named, unnamed active, and soft-deleted claimants across service, REST, and MCP', async () => {
    const staff = await createTestUser({ administrator: true })
    const named = await createTestUser()
    const unnamed = await createTestUser({ noUsername: true })
    const deleted = await createTestUser()
    const topicSuffix = crypto.randomUUID().slice(0, 8)
    const topicId = await insertTestTopic({
      name: `Actor Status Topic ${topicSuffix}`,
      slug: `actor-status-${topicSuffix}`,
      createdById: staff.id,
    })

    const createdNamed = await createTopicClaim(named.id, {
      topicId,
      claimedRole: 'Issuer',
      evidence: 'Named proof',
    })
    const createdUnnamed = await createTopicClaim(unnamed.id, {
      topicId,
      claimedRole: 'Issuer',
      evidence: 'Unnamed proof',
    })
    const createdDeleted = await createTopicClaim(deleted.id, {
      topicId,
      claimedRole: 'Issuer',
      evidence: 'Deleted proof',
    })

    for (const [user, claim] of [
      [named, createdNamed.claim],
      [unnamed, createdUnnamed.claim],
      [deleted, createdDeleted.claim],
    ] as const) {
      const ctx = await requireTopicClaimOnTopic(topicId, claim.id)
      await submitTopicClaimForManualReview(user.id, ctx, ctx.claim.evidence)
    }
    await softDeleteUser(deleted.id)

    expect(await getTopicClaimById(createdNamed.claim.id)).toMatchObject({
      claimant_user_id: named.id,
      claimant_username: named.username,
      claimant_is_deleted: false,
    })
    expect(await getTopicClaimById(createdUnnamed.claim.id)).toMatchObject({
      claimant_user_id: unnamed.id,
      claimant_username: null,
      claimant_display_name: null,
      claimant_is_deleted: false,
    })
    expect(await getTopicClaimById(createdDeleted.claim.id)).toMatchObject({
      claimant_user_id: deleted.id,
      claimant_username: null,
      claimant_display_name: null,
      claimant_is_deleted: true,
    })

    expect((await requireTopicClaimOnTopic(topicId, createdUnnamed.claim.id)).claim).toMatchObject({
      claimant_username: null,
      claimant_is_deleted: false,
    })
    expect((await requireTopicClaimOnTopic(topicId, createdDeleted.claim.id)).claim).toMatchObject({
      claimant_username: null,
      claimant_is_deleted: true,
    })

    const topicPage = await listTopicClaimsForTopic(topicId, { limit: 10 })
    const byId = new Map(topicPage.results.map(row => [row.id, row]))
    expect(byId.get(createdNamed.claim.id)?.claimant_is_deleted).toBe(false)
    expect(byId.get(createdUnnamed.claim.id)?.claimant_is_deleted).toBe(false)
    expect(byId.get(createdDeleted.claim.id)?.claimant_is_deleted).toBe(true)

    const userPage = await listTopicClaimsForUser(unnamed.id, { topicIds: [topicId] })
    expect(userPage.results[0]).toMatchObject({
      id: createdUnnamed.claim.id,
      claimant_username: null,
      claimant_is_deleted: false,
    })

    const staffReq = createRequest()
    await staffReq.authenticateAs(staff)
    const maxId = [createdNamed.claim.id, createdUnnamed.claim.id, createdDeleted.claim.id]
      .toSorted()
      .at(-1)!
    const nextHex = (BigInt(`0x${maxId.replaceAll('-', '')}`) + 1n).toString(16).padStart(32, '0')
    const afterId = `${nextHex.slice(0, 8)}-${nextHex.slice(8, 12)}-${nextHex.slice(12, 16)}-${nextHex.slice(16, 20)}-${nextHex.slice(20)}`
    const cursorBefore = encodeScopedUuidCursor(afterId, 'topic-claims:staff:pending:id-desc')
    const adminRes = await staffReq
      .get('/api/v1/admin/topic-claims')
      .query({ after: cursorBefore, limit: 25 })
      .expect(200)
    const adminById = new Map(
      (adminRes.body.claims as Array<{ id: string; claimant_is_deleted: boolean | null }>).map(
        row => [row.id, row],
      ),
    )
    expect(adminById.get(createdUnnamed.claim.id)?.claimant_is_deleted).toBe(false)
    expect(adminById.get(createdDeleted.claim.id)?.claimant_is_deleted).toBe(true)

    const mcpStaff = (await callStructuredMcpTool(
      caller(staff),
      'list_pending_topic_claims',
      { after: cursorBefore, limit: 25 },
      ['moderation:read'],
    )) as { claims: Array<{ id: string; claimant_is_deleted: boolean | null }> }
    const mcpStaffById = new Map(mcpStaff.claims.map(row => [row.id, row]))
    expect(mcpStaffById.get(createdUnnamed.claim.id)?.claimant_is_deleted).toBe(false)
    expect(mcpStaffById.get(createdDeleted.claim.id)?.claimant_is_deleted).toBe(true)

    // Non-staff claimant sees only their own claim and gets 403 on admin endpoint / 404 on other claims
    const claimantReq = createRequest()
    await claimantReq.authenticateAs(unnamed)
    await claimantReq.get('/api/v1/admin/topic-claims').expect(403)
    await claimantReq.get(`/api/v1/topics/${topicId}/claims/${createdDeleted.claim.id}`).expect(404)
    const ownTopicRes = await claimantReq.get(`/api/v1/topics/${topicId}/claims`).expect(200)
    expect(ownTopicRes.body.results).toHaveLength(1)
    expect(ownTopicRes.body.results[0]).toMatchObject({
      id: createdUnnamed.claim.id,
      claimant_user_id: unnamed.id,
      claimant_is_deleted: false,
    })
    const ownMyRes = await claimantReq
      .get('/api/v1/my/topic-claims')
      .query({ topic_ids: topicId })
      .expect(200)
    expect(ownMyRes.body.results[0]).toMatchObject({
      id: createdUnnamed.claim.id,
      claimant_is_deleted: false,
    })

    const mcpOwn = (await callStructuredMcpTool(
      caller(unnamed),
      'read_my_topic_claims',
      optionArgs('get', { topic: topicId, claim_id: createdUnnamed.claim.id }),
      ['topic-claims:read'],
    )) as { claim: { id: string; claimant_is_deleted: boolean | null } }
    expect(mcpOwn.claim).toMatchObject({
      id: createdUnnamed.claim.id,
      claimant_is_deleted: false,
    })
    await expectMcpToolFunctionThrows(
      caller(unnamed),
      'read_my_topic_claims',
      optionArgs('get', { topic: topicId, claim_id: createdDeleted.claim.id }),
      { status: 404, message: 'Claim not found' },
    )
  })
})
