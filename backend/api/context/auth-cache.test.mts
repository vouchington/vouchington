import { createMembership } from '@services/memberships/create'
import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestSku, createTestUser } from '@voucha/test-helpers'
import { runAfterPostgresWriteForTest } from '@voucha/test-helpers/injected-failures'
import { revokeAuthenticatedSession, revokeAllAuthenticatedSessions } from '@services/jwt-session'
import { addUserRole } from '@services/users/roles-permissions'
import { suspendUser, unsuspendUser } from '@services/users/suspension'
import { deleteUser } from '@services/users/delete'
import { getUserPrivateByAnyCached } from '@services/entity-fetch'
import { sessionValkeyClient } from '@data-stores/valkey/clients'
import { getValidSessionKey } from '@data-stores/valkey/session-validity'

const path = '/api/v1/my/identity'

async function warmIdentity() {
  const user = await createTestUser()
  const request = createRequest()
  await request.authenticateAs(user)
  await request.get(path).expect(200)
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

  it('returns newly granted roles on the next request', async () => {
    const { request, user } = await warmIdentity()
    await addUserRole(user.id, 'moderator')
    const response = await request.get(path).expect(200)
    expect(response.body.identity.roles).toContain('moderator')
  })

  it('enforces suspension and lifting on the next mutation', async () => {
    const admin = await createTestUser({ administrator: true })
    const { request, user } = await warmIdentity()
    await suspendUser(admin, user.id, 'refuse')
    await request.patch(path).send({ use_display_name_from: 'username' }).expect(403)
    await unsuspendUser(admin, user.id)
    await request.patch(path).send({ use_display_name_from: 'username' }).expect(200)
  })

  it('refreshes the acting user after a membership grant', async () => {
    const { request, user } = await warmIdentity()
    const sku = await createTestSku()
    await createMembership({ userId: user.id, plan: 'plus', skuId: sku.id, durationDays: 30 })
    const response = await request.get(path).expect(200)
    expect(response.body.identity.membership_plan).toBe('plus')
  })

  it('evicts both sessions and the user on account deletion', async () => {
    const { request, user } = await warmIdentity()
    const other = createRequest()
    await other.authenticateAs(user)
    await other.get(path).expect(200)
    await deleteUser(user, user)
    expect(
      await sessionValkeyClient.mget([request.sid, other.sid].map(getValidSessionKey)),
    ).toEqual([null, null])
    await request.get(path).expect(401)
    await other.get(path).expect(401)
    expect(await getUserPrivateByAnyCached(user.id)).toBeNull()
  })
})
