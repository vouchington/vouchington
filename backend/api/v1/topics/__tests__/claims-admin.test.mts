import { describe, it, expect, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertTestTopic, insertTestTopicClaim } from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { createTopicClaim } from '@services/topic-claims/create'
import { adminVerifyTopicClaim } from '@services/topic-claims/admin-verify'

describe('GET /api/v1/my/topic-claims', () => {
  let regularUser: PrivateUser

  beforeAll(async () => {
    regularUser = await createTestUser()
  })

  it('returns empty list for user with no claims', async () => {
    const request = createRequest()
    await request.authenticateAs(regularUser)
    const response = await request.get('/api/v1/my/topic-claims').expect(200)
    expect(Array.isArray(response.body.results)).toBe(true)
  })

  it('returns claims for user who has made claims', async () => {
    const claimUser = await createTestUser()
    const creator = await createTestUser()
    const myTopicId = await insertTestTopic({
      name: `My Claims Topic ${crypto.randomUUID().slice(0, 8)}`,
      slug: `my-claims-topic-${crypto.randomUUID().slice(0, 8)}`,
      createdById: creator.id,
    })
    await createTopicClaim(claimUser.id, { topicId: myTopicId, claimedRole: 'Owner', evidence: '' })

    const request = createRequest()
    await request.authenticateAs(claimUser)
    const response = await request.get('/api/v1/my/topic-claims').expect(200)
    expect(response.body.results.length).toBeGreaterThan(0)
    expect(
      response.body.results.every(
        (c: { claimant_user_id: string; state: string }) =>
          c.claimant_user_id === claimUser.id && c.state === 'pending',
      ),
    ).toBe(true)
  })

  it('filters verified claims for normalized boolean query values', async () => {
    const claimUser = await createTestUser()
    const staff = await createTestUser({ administrator: true })
    const creator = await createTestUser()
    const verifiedTopicId = await insertTestTopic({
      name: `Verified Claims Topic ${crypto.randomUUID().slice(0, 8)}`,
      slug: `verified-claims-topic-${crypto.randomUUID().slice(0, 8)}`,
      createdById: creator.id,
    })
    const pendingTopicId = await insertTestTopic({
      name: `Pending Claims Topic ${crypto.randomUUID().slice(0, 8)}`,
      slug: `pending-claims-topic-${crypto.randomUUID().slice(0, 8)}`,
      createdById: creator.id,
    })
    const { claim: verified } = await createTopicClaim(claimUser.id, {
      topicId: verifiedTopicId,
      claimedRole: 'Issuer',
      evidence: '',
    })
    await adminVerifyTopicClaim(staff.id, verified.id)
    const { claim: pending } = await createTopicClaim(claimUser.id, {
      topicId: pendingTopicId,
      claimedRole: 'Operator',
      evidence: '',
    })

    const request = createRequest()
    await request.authenticateAs(claimUser)
    const all = await request.get('/api/v1/my/topic-claims').expect(200)
    expect(all.body.results.map((claim: { id: string }) => claim.id)).toEqual(
      expect.arrayContaining([verified.id, pending.id]),
    )

    for (const verifiedOnly of ['1', 'TRUE']) {
      const filtered = await request
        .get('/api/v1/my/topic-claims')
        .query({ verified_only: verifiedOnly })
        .expect(200)
      expect(filtered.body.results.map((claim: { id: string }) => claim.id)).toEqual([verified.id])
    }
  })
})

describe('GET /api/v1/admin/topic-claims', () => {
  let staffUser: PrivateUser
  let regularUser: PrivateUser

  beforeAll(async () => {
    staffUser = await createTestUser({ administrator: true })
    regularUser = await createTestUser()
  })

  it('returns 403 for non-staff', async () => {
    const request = createRequest()
    await request.authenticateAs(regularUser)
    await request.get('/api/v1/admin/topic-claims').expect(403)
  })

  it.each([false, true])(
    'pages submitted claims with verified_only=%s and rejects cross-list cursors',
    async verified => {
      const staffRequest = createRequest()
      await staffRequest.authenticateAs(staffUser)
      const topicId = await insertTestTopic({
        name: `Queue test ${crypto.randomUUID()}`,
        slug: `queue-${crypto.randomUUID()}`,
        createdById: staffUser.id,
      })
      const missing = new Set<string>()
      for (const claimantUserId of [staffUser.id, regularUser.id]) {
        const id = await insertTestTopicClaim({ topicId, claimantUserId })
        missing.add(id)
        if (verified) await adminVerifyTopicClaim(staffUser.id, id)
      }
      const path = '/api/v1/admin/topic-claims'
      const query = { verified_only: String(verified), limit: 1 }
      const first = await staffRequest.get(path).query(query).expect(200)
      expect(first.body.claims).toHaveLength(1)
      expect(first.body.page_info.has_next_page).toBe(true)
      const after = first.body.page_info.end_cursor
      let page = first
      while (true) {
        expect(page.body.claims).toHaveLength(1)
        const claim = page.body.claims[0]
        missing.delete(claim.id)
        expect(Boolean(claim.verified_at)).toBe(verified)
        expect(claim.revoked_at).toBeNull()
        expect(claim.rejected_at).toBeNull()
        expect(verified || Boolean(claim.submitted_at)).toBe(true)
        if (!missing.size || !page.body.page_info.has_next_page) break
        page = await staffRequest
          .get(path)
          .query({ ...query, after: page.body.page_info.end_cursor })
          .expect(200)
        expect(page.body.claims[0].id.localeCompare(claim.id)).toBeLessThan(0)
      }
      expect(missing.size).toBe(0)
      await staffRequest
        .get(path)
        .query({ after, verified_only: String(!verified) })
        .expect(400)
    },
  )
})

describe('POST /api/v1/admin/topic-claims/:id/verification and rejection and revocation', () => {
  let staffUser: PrivateUser
  let regularUser: PrivateUser

  beforeAll(async () => {
    staffUser = await createTestUser({ administrator: true })
    regularUser = await createTestUser()
  })

  it('returns 403 for non-staff on verification', async () => {
    const request = createRequest()
    await request.authenticateAs(regularUser)
    await request.post(`/api/v1/admin/topic-claims/${crypto.randomUUID()}/verification`).expect(403)
  })

  it('verifies a claim as staff', async () => {
    const claimant = await createTestUser()
    const creator = await createTestUser()
    const topicId = await insertTestTopic({
      name: `Admin Verify Topic ${crypto.randomUUID().slice(0, 8)}`,
      slug: `admin-verify-topic-${crypto.randomUUID().slice(0, 8)}`,
      createdById: creator.id,
    })
    const { claim } = await createTopicClaim(claimant.id, {
      topicId,
      claimedRole: 'Issuer',
      evidence: '',
    })

    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request
      .post(`/api/v1/admin/topic-claims/${claim.id}/verification`)
      .expect(200)
    expect(response.body.claim.verified_at).not.toBeNull()
  })

  it('rejects a claim as staff and returns 422 without rejection_reason', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    await request
      .post(`/api/v1/admin/topic-claims/${crypto.randomUUID()}/rejection`)
      .set('Content-Type', 'application/json')
      .send({})
      .expect(422)
  })

  it('rejects a claim as staff with rejection_reason', async () => {
    const claimant = await createTestUser()
    const creator = await createTestUser()
    const topicId = await insertTestTopic({
      name: `Admin Reject Topic ${crypto.randomUUID().slice(0, 8)}`,
      slug: `admin-reject-topic-${crypto.randomUUID().slice(0, 8)}`,
      createdById: creator.id,
    })
    const { claim } = await createTopicClaim(claimant.id, {
      topicId,
      claimedRole: 'Issuer',
      evidence: '',
    })

    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request
      .post(`/api/v1/admin/topic-claims/${claim.id}/rejection`)
      .set('Content-Type', 'application/json')
      .send({ rejection_reason: 'Insufficient evidence provided.' })
      .expect(200)
    expect(response.body.claim.rejected_at).not.toBeNull()
  })

  it('revokes a verified claim as staff', async () => {
    const claimant = await createTestUser()
    const creator = await createTestUser()
    const topicId = await insertTestTopic({
      name: `Admin Revoke Topic ${crypto.randomUUID().slice(0, 8)}`,
      slug: `admin-revoke-topic-${crypto.randomUUID().slice(0, 8)}`,
      createdById: creator.id,
    })
    const { claim } = await createTopicClaim(claimant.id, {
      topicId,
      claimedRole: 'Issuer',
      evidence: '',
    })
    await adminVerifyTopicClaim(staffUser.id, claim.id)

    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request
      .post(`/api/v1/admin/topic-claims/${claim.id}/revocation`)
      .set('Content-Type', 'application/json')
      .send({ revocation_reason: 'Ownership transferred.' })
      .expect(200)
    expect(response.body.claim.revoked_at).not.toBeNull()
  })

  it('returns 422 for revocation without revocation_reason', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    await request
      .post(`/api/v1/admin/topic-claims/${crypto.randomUUID()}/revocation`)
      .set('Content-Type', 'application/json')
      .send({})
      .expect(422)
  })
})
