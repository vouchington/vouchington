import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { ACCOUNT_SUSPENDED } from '@modules/on-error/error-codes'
import { describe, expect, it } from 'vitest'
import { createTestAccountChangeProof } from '@voucha/test-helpers/account-change'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { getPrivateUserByIdOrSlug } from '@services/users'

describe('suspended account deletion exception', () => {
  it('allows self-deletion but does not allow deleting another account', async () => {
    const owner = await createTestUser({ extraRoles: ['administrator'] })
    const target = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(owner)
    const re_auth_token = await createTestAccountChangeProof(owner.id, request)
    await suspendUserForTest(owner.id)

    const crossAccount = await request.delete(`/api/v1/users/${target.id}`)
    expect(crossAccount.status).toBe(403)
    expect(crossAccount.body.code).toBe(ACCOUNT_SUSPENDED)
    expect(await getPrivateUserByIdOrSlug(target.id)).not.toBeNull()

    const selfDelete = await request
      .delete(`/api/v1/users/${owner.id}`)
      .send({ re_auth_token })
      .expect(202)
    expect(selfDelete.body.logout).toBe(true)
    expect(await getPrivateUserByIdOrSlug(owner.id)).toBeNull()
  })
})
