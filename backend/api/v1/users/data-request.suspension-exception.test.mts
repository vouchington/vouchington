import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { ACCOUNT_SUSPENDED } from '@modules/on-error/error-codes'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { getLatestDataRequest } from '@services/account-data-requests'

describe('suspended data-export exception', () => {
  it('allows a suspended user to request only their own export', async () => {
    const owner = await createTestUser({ extraRoles: ['administrator'] })
    const other = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(owner)
    await suspendUserForTest(owner.id)

    const selfRequest = await request.post(`/api/v1/users/${owner.id}/data-request`).expect(201)
    expect(selfRequest.body.status).toBe('pending')
    expect(await getLatestDataRequest(owner.id, owner.id)).toMatchObject({
      id: selfRequest.body.id,
      user_id: owner.id,
      requested_by_id: owner.id,
    })

    const crossAccount = await request.post(`/api/v1/users/${other.id}/data-request`)
    expect(crossAccount.status).toBe(403)
    expect(crossAccount.body.code).toBe(ACCOUNT_SUSPENDED)
    expect(await getLatestDataRequest(other.id, owner.id)).toBeNull()
  })
})
