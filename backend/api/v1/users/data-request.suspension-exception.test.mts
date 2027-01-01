import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { ACCOUNT_SUSPENDED } from '@modules/on-error/error-codes'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import {
  createDataRequest,
  getLatestDataRequest,
  markDataRequestProcessing,
  markDataRequestReady,
} from '@services/account-data-requests'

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

  it('blocks a suspended administrator from reading or streaming another user export while keeping self reads working', async () => {
    const owner = await createTestUser({ extraRoles: ['administrator'] })
    const other = await createTestUser()

    const otherExport = await createDataRequest(other.id, owner.id)
    expect(await markDataRequestProcessing(otherExport.id)).toBe(true)
    expect(
      await markDataRequestReady(
        otherExport.id,
        `${otherExport.id}.zip`,
        new Date(Date.now() + 60_000),
      ),
    ).toBe(true)

    const selfExport = await createDataRequest(owner.id, owner.id)
    expect(await markDataRequestProcessing(selfExport.id)).toBe(true)
    expect(
      await markDataRequestReady(
        selfExport.id,
        `${selfExport.id}.zip`,
        new Date(Date.now() + 60_000),
      ),
    ).toBe(true)

    const request = createRequest()
    await request.authenticateAs(owner)
    await suspendUserForTest(owner.id)

    const selfRead = await request.get(`/api/v1/users/${owner.id}/data-request`).expect(200)
    expect(selfRead.body.id).toBe(selfExport.id)
    expect(selfRead.body.status).toBe('ready')
    expect(selfRead.body.download_url).toContain('X-Amz-Signature')

    const selfStream = await request
      .get(`/api/v1/users/${owner.id}/data-request/stream?request_id=${selfExport.id}`)
      .expect(200)
    expect(selfStream.text).toContain('ready')

    const crossRead = await request.get(`/api/v1/users/${other.id}/data-request`)
    expect(crossRead.status).toBe(403)
    expect(crossRead.body.code).toBe(ACCOUNT_SUSPENDED)
    expect(JSON.stringify(crossRead.body)).not.toContain('X-Amz-Signature')

    const crossStreamLatest = await request.get(`/api/v1/users/${other.id}/data-request/stream`)
    expect(crossStreamLatest.status).toBe(403)
    expect(crossStreamLatest.body.code).toBe(ACCOUNT_SUSPENDED)

    const crossStreamById = await request.get(
      `/api/v1/users/${other.id}/data-request/stream?request_id=${otherExport.id}`,
    )
    expect(crossStreamById.status).toBe(403)
    expect(crossStreamById.body.code).toBe(ACCOUNT_SUSPENDED)
  })
})
