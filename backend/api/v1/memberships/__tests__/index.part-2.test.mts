import { describe, it, expect, beforeAll } from 'vitest'

import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, suspendTestUser } from '@voucha/test-helpers'

import {
  createTestSku,
  createRetiredTestSku,
  createTestMembership,
  getTestGrantQueue,
  getTestMembershipRaw,
} from '@voucha/test-helpers/entities/memberships'

import type { PrivateUser } from '@services/users/types'

import { v7 } from 'uuid'

describe('index', () => {
  let admin: PrivateUser

  let regularUser: PrivateUser

  let otherUser: PrivateUser

  beforeAll(async () => {
    admin = await createTestUser({ administrator: true })
    regularUser = await createTestUser()
    otherUser = await createTestUser()
  })

  describe('POST /api/v1/membership-grants', () => {
    it('returns 403 for non-admin users', async () => {
      const request = createRequest()
      await request.authenticateAs(regularUser)
      await request.post('/api/v1/membership-grants').send({}).expect(403)
    })

    it('returns 403 for suspended administrators', async () => {
      const suspendedAdmin = await createTestUser({ administrator: true })
      await suspendTestUser(suspendedAdmin.id, 'membership grant test')
      const request = createRequest()
      await request.authenticateAs(suspendedAdmin)
      await request.post('/api/v1/membership-grants').send({}).expect(403)
    })

    it('returns 422 for missing fields', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)
      await request.post('/api/v1/membership-grants').send({}).expect(422)
    })

    it('returns 422 for a JSON null body', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)
      await request
        .post('/api/v1/membership-grants')
        .set('Content-Type', 'application/json')
        .send('null')
        .expect(422)
    })

    it('returns 422 for missing user_id', async () => {
      const sku = await createTestSku({ plan: 'plus' })
      const request = createRequest()
      await request.authenticateAs(admin)
      await request
        .post('/api/v1/membership-grants')
        .send({ plan: 'plus', sku_id: sku.id, duration_days: 30 })
        .expect(422)
    })

    it('returns 422 for missing sku_id', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)
      await request
        .post('/api/v1/membership-grants')
        .send({ user_id: regularUser.id, plan: 'plus', duration_days: 30 })
        .expect(422)
    })

    it('returns 422 for invalid plan', async () => {
      const sku = await createTestSku({ plan: 'plus' })
      const request = createRequest()
      await request.authenticateAs(admin)
      await request
        .post('/api/v1/membership-grants')
        .send({
          user_id: regularUser.id,
          plan: 'invalid',
          sku_id: sku.id,
          duration_days: 30,
        })
        .expect(422)
    })

    it('returns 422 for missing duration_days', async () => {
      const sku = await createTestSku({ plan: 'plus' })
      const request = createRequest()
      await request.authenticateAs(admin)
      await request
        .post('/api/v1/membership-grants')
        .send({ user_id: regularUser.id, plan: 'plus', sku_id: sku.id })
        .expect(422)
    })

    it.each([0, 1.5, 3661])('returns 400 for invalid duration_days %s', async durationDays => {
      const sku = await createTestSku({ plan: 'plus' })
      const request = createRequest()
      await request.authenticateAs(admin)
      await request
        .post('/api/v1/membership-grants')
        .send({
          user_id: regularUser.id,
          plan: 'plus',
          sku_id: sku.id,
          duration_days: durationDays,
        })
        .expect(400)
    })

    it('returns 400 for nonexistent sku_id', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)
      await request
        .post('/api/v1/membership-grants')
        .send({
          user_id: regularUser.id,
          plan: 'plus',
          sku_id: '00000000-0000-0000-0000-000000000000',
          duration_days: 30,
        })
        .expect(400)
    })

    it('returns 400 for nonexistent user_id', async () => {
      const sku = await createTestSku({ plan: 'plus' })
      const nonexistentUserId = v7()
      const request = createRequest()
      await request.authenticateAs(admin)
      await request
        .post('/api/v1/membership-grants')
        .send({
          user_id: nonexistentUserId,
          plan: 'plus',
          sku_id: sku.id,
          duration_days: 30,
        })
        .expect(400)
    })

    it('grants membership to user', async () => {
      const grantee = await createTestUser()
      const sku = await createTestSku({ plan: 'pro' })

      const request = createRequest()
      await request.authenticateAs(admin)
      const response = await request
        .post('/api/v1/membership-grants')
        .send({ user_id: grantee.id, plan: 'pro', sku_id: sku.id, duration_days: 45 })
        .expect(201)

      expect(response.body).toEqual({
        membership: { id: expect.any(String) },
        grant: { id: expect.any(String) },
        queued: false,
      })
    })

    it('refuses a second staff grant without writing another grant or activation', async () => {
      const member = await createTestUser()
      const sku = await createTestSku({ plan: 'plus' })
      const request = createRequest()
      await request.authenticateAs(admin)
      const body = { user_id: member.id, plan: 'plus', sku_id: sku.id, duration_days: 30 }
      const first = await request.post('/api/v1/membership-grants').send(body).expect(201)
      const second = await request.post('/api/v1/membership-grants').send(body).expect(409)

      expect(second.body).toMatchObject({
        code: 'MEMBERSHIP_GRANT_CONFLICT',
        details: { kind: 'staff_grant', grant_id: first.body.grant.id },
      })
      await expect(getTestGrantQueue(member.id)).resolves.toMatchObject({
        grant_ids: [first.body.grant.id],
        active_grant_ids: [first.body.grant.id],
        open_activation_count: 1,
      })
    })

    it('refuses a grant without changing paid access', async () => {
      const activeMembership = await createTestMembership({
        user_id: otherUser.id,
        plan: 'plus',
        stripe_customer_id: `cus_grant_conflict_${Date.now()}`,
        stripe_subscription_id: `sub_grant_conflict_${Date.now()}`,
      })
      const sku = await createTestSku({ plan: 'pro' })

      const request = createRequest()
      await request.authenticateAs(admin)
      const response = await request
        .post('/api/v1/membership-grants')
        .send({ user_id: otherUser.id, plan: 'pro', sku_id: sku.id, duration_days: 30 })
        .expect(409)

      expect(response.body).toMatchObject({
        code: 'MEMBERSHIP_GRANT_CONFLICT',
        details: { kind: 'paid_subscription' },
      })
      await expect(getTestGrantQueue(otherUser.id)).resolves.toMatchObject({
        grant_ids: null,
        open_activation_count: 0,
      })
      await expect(getTestMembershipRaw(activeMembership.id)).resolves.toMatchObject({
        id: activeMembership.id,
        plan: 'plus',
      })
    })

    it('returns 400 when SKU plan does not match', async () => {
      const sku = await createTestSku({ plan: 'plus' })

      const request = createRequest()
      await request.authenticateAs(admin)
      await request
        .post('/api/v1/membership-grants')
        .send({ user_id: regularUser.id, plan: 'pro', sku_id: sku.id, duration_days: 30 })
        .expect(400)
    })

    it('returns 400 for a retired SKU', async () => {
      const sku = await createRetiredTestSku({ plan: 'plus' })
      const request = createRequest()
      await request.authenticateAs(admin)

      await request
        .post('/api/v1/membership-grants')
        .send({ user_id: regularUser.id, plan: 'plus', sku_id: sku.id, duration_days: 30 })
        .expect(400)
    })
  })

  describe('GET /api/v1/memberships/history/:userId', () => {
    it('returns 403 for non-admin users', async () => {
      const request = createRequest()
      await request.authenticateAs(regularUser)
      await request.get(`/api/v1/memberships/history/${regularUser.id}`).expect(403)
    })

    it('returns empty history for user with no membership', async () => {
      const historyUser = await createTestUser()

      const request = createRequest()
      await request.authenticateAs(admin)
      const response = await request
        .get(`/api/v1/memberships/history/${historyUser.id}`)
        .expect(200)

      expect(response.body).toHaveProperty('results')
      expect(response.body.results).toHaveLength(0)
      expect(response.body.page_info).toEqual({
        has_next_page: false,
        start_cursor: null,
        end_cursor: null,
      })
    })

    it('returns history with changes after granting membership', async () => {
      const historyUser = await createTestUser()
      const sku = await createTestSku({ plan: 'plus' })

      // Grant membership
      const grantRequest = createRequest()
      await grantRequest.authenticateAs(admin)
      await grantRequest
        .post('/api/v1/membership-grants')
        .send({ user_id: historyUser.id, plan: 'plus', sku_id: sku.id, duration_days: 30 })
        .expect(201)
      // Check history
      const request = createRequest()
      await request.authenticateAs(admin)
      const response = await request
        .get(`/api/v1/memberships/history/${historyUser.id}`)
        .expect(200)

      expect(response.body.results.length).toBeGreaterThanOrEqual(1)
      const adminGrant = response.body.results.find(
        (c: { change_type: string }) => c.change_type === 'admin_grant',
      )
      expect(adminGrant).toBeDefined()
    })
  })
})
