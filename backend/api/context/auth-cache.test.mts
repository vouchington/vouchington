import { caches } from '@services/entity-cache/caches'
import { invalidate } from '@services/entity-cache/invalidate'
import { createTestFamilyMembership } from '@voucha/test-helpers/entities/memberships/family'
import { rejectTestMembershipProviderEvidence } from '@voucha/test-helpers/entities/memberships/updates'
import { randomUUID } from 'node:crypto'
import {
  connectOAuthAccountToUser,
  runOAuthAccountConnectionPostCommitEffects,
} from '@services/oauth-accounts/connect'
import { createMembership } from '@services/memberships/create'
import { describe, it, expect, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestSku, createTestUser, insertTestOAuthAccount } from '@voucha/test-helpers'
import { runAfterPostgresWriteForTest } from '@voucha/test-helpers/injected-failures'
import { revokeAuthenticatedSession, revokeAllAuthenticatedSessions } from '@services/jwt-session'
import { addUserRole } from '@services/users/roles-permissions'
import { suspendUser, unsuspendUser } from '@services/users/suspension'
import { getUserPrivateByAnyCached } from '@services/entity-fetch'
import { sessionValkeyClient } from '@data-stores/valkey/clients'
import { getValidSessionKey } from '@data-stores/valkey/session-validity'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'

const path = '/api/v1/my/identity'

async function warmIdentity() {
  const user = await createTestUser()
  const request = createRequest()
  await settleCacheFills(async () => {
    await request.authenticateAs(user)
    await request.get(path).expect(200)
  })
  expect(await sessionValkeyClient.get(getValidSessionKey(request.sid))).toBeTruthy()
  return { request, user }
}

describe('signed-in request cache', () => {
  it('serves a warm signed-in identity without either primary lookup', async () => {
    const { request, user } = await warmIdentity()
    const queries: string[] = []
    const restore = runAfterPostgresWriteForTest(statement => {
      queries.push(statement)
    })
    try {
      const response = await request.get(path).expect(200)
      expect(response.body.identity.id).toBe(user.id)
      expect(queries).toEqual([])
    } finally {
      restore()
    }
  })

  it.each(['single', 'all'])('denies the next request after %s revocation', async action => {
    const { request, user } = await warmIdentity()
    if (action === 'single') await revokeAuthenticatedSession(user.id, request.sid)
    else await revokeAllAuthenticatedSessions(user.id)
    expect(await sessionValkeyClient.get(getValidSessionKey(request.sid))).toBeNull()
    await request.get(path).expect(401)
  })

  it('confirms a negative private cache result before clearing a signed-in user', async () => {
    const { request, user } = await warmIdentity()
    await caches.users_private.set(user.id, null)
    const response = await request.get(path).expect(200)
    expect(response.body.identity.id).toBe(user.id)
    await request.get(path).expect(200)
  })

  it('returns a newly connected GitHub account on the next request', async () => {
    const { request, user } = await warmIdentity()
    const providerId = randomUUID()
    await insertTestOAuthAccount('github', providerId)
    await connectOAuthAccountToUser('github', user.id, providerId)
    await runOAuthAccountConnectionPostCommitEffects(user.id)
    const response = await request.get(path).expect(200)
    expect(response.body.identity.github_account?.id).toBe(providerId)
  })

  it('returns newly granted roles on the next request', async () => {
    const { request, user } = await warmIdentity()
    await addUserRole(user.id, 'developer')
    const response = await request.get(path).expect(200)
    expect(response.body.identity.roles).toContain('developer')
  })

  it('enforces suspension and lifting on the next mutation', async () => {
    const admin = await createTestUser({ administrator: true })
    const { request, user } = await warmIdentity()
    await suspendUser(admin, user.id, 'refuse')
    await request.patch(path).send({ use_display_name_from: 'username' }).expect(403)
    await unsuspendUser(admin, user.id)
    await request.patch(path).send({ use_display_name_from: 'username' }).expect(200)
  })

  it('stops trusting a missed suspension eviction after 30 seconds', async () => {
    const admin = await createTestUser({ administrator: true })
    const { user } = await warmIdentity()
    const stale = await settleCacheFills(() => getUserPrivateByAnyCached(user.id))
    expect(stale?.suspended_at).toBeNull()
    using eviction = vi.spyOn(invalidate, 'usersWithMetrics').mockResolvedValueOnce(undefined)
    await suspendUser(admin, user.id, 'refuse')
    expect(eviction).toHaveBeenCalledWith(user.id)
    expect((await getUserPrivateByAnyCached(user.id))?.suspended_at).toBeNull()
    using now = vi.spyOn(Date, 'now')
    now.mockReturnValue(Date.now() + 30_000)
    expect((await getUserPrivateByAnyCached(user.id))?.suspended_at).toBeTruthy()
  })

  it('refreshes the acting user after a membership grant', async () => {
    const { request, user } = await warmIdentity()
    const sku = await createTestSku()
    await createMembership({ userId: user.id, plan: 'plus', skuId: sku.id, durationDays: 30 })
    const response = await request.get(path).expect(200)
    expect(response.body.identity.membership_plan).toBe('plus')
  })

  it.each(['source', 'membership'])(
    'rechecks family authority at the %s deadline',
    async boundary => {
      const user = await createTestUser()
      const sku = await createTestSku({ plan: 'plus', provider_application_id: randomUUID() })
      const early = new Date(Date.now() + 10_000)
      const late = new Date(early.getTime() + 10_000)
      const family = await createTestFamilyMembership({
        userId: user.id,
        applicationId: sku.provider_application_id,
        membershipProductId: sku.id,
        membershipProviderProductId: sku.membership_provider_product_id,
        expiresAt: boundary === 'membership' ? early : late,
        sourceExpiresAt: boundary === 'source' ? early : late,
      })
      const warm = await settleCacheFills(() => getUserPrivateByAnyCached(user.id))
      expect(warm?.membership_plan).toBe('plus')
      // Change the primary without invalidation so a fresh lookup is observable.
      await rejectTestMembershipProviderEvidence(family.id)
      expect((await getUserPrivateByAnyCached(user.id))?.membership_plan).toBe('plus')
      using now = vi.spyOn(Date, 'now')
      now.mockReturnValue(early.getTime())
      expect((await getUserPrivateByAnyCached(user.id))?.membership_plan).toBeNull()
    },
  )

  it('evicts both sessions and the user on account deletion', async () => {
    const { request, user } = await warmIdentity()
    const other = createRequest()
    await other.authenticateAs(user)
    await other.get(path).expect(200)
    await deleteUserForTest(user, user)
    expect(
      await sessionValkeyClient.mget([request.sid, other.sid].map(getValidSessionKey)),
    ).toEqual([null, null])
    await request.get(path).expect(401)
    await other.get(path).expect(401)
    expect(await getUserPrivateByAnyCached(user.id)).toBeNull()
  })
})
