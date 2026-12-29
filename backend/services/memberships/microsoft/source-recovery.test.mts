import { addRecoveryPurchases } from '@voucha/test-helpers/membership-recovery-purchases'
import { membershipWorkConfig } from '../work-limits.mts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { uuidAfter, uuidBefore } from '@voucha/test-helpers/uuid-before'
import * as httpDispatchers from '../../../modules/utils/http.mts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { memberships } from '@queues/memberships/queues'
import { getMembershipByUserId } from '@services/memberships'
import {
  activeClient,
  createFixture,
  projectSource,
  unavailableClient,
} from '@voucha/test-helpers/microsoft-store-recovery-fixture'
import { createTestMicrosoftStoreIdKey } from '@voucha/test-helpers/microsoft-store-id-key'
import {
  countTestMicrosoftStoreVerifications,
  countTestPendingMicrosoftStoreVerifications,
  setMicrosoftSourcePaidThrough,
  withMicrosoftRecoveryCursor,
  getTestPendingMicrosoftStoreVerification,
} from '@voucha/test-helpers/microsoft-store-memberships'
import { getMembershipVerification } from '../verifications.mts'
import { processWithMicrosoftStore } from '@voucha/test-helpers/microsoft-store-provider-stub'
import {
  advanceMicrosoftStoreSourceRecoveryCursor,
  findRecoverableMicrosoftStoreSourceJobs,
  reconcileMicrosoftStoreSource,
  renewAndReconcileMicrosoftStoreSource,
} from './source-recovery.mts'

describe('Microsoft Store source recovery', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('visits sibling purchases once, resets at the frozen end and starts a fresh sweep', async () => {
    const first = await projectSource(await createFixture())
    const second = uuidAfter(first)
    const third = uuidAfter(second)
    await addRecoveryPurchases(first, [second, third])
    await setMicrosoftSourcePaidThrough(second, new Date(Date.now() - 91 * 86_400_000))
    const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
      source_recovery_batch_size: 2,
    })
    try {
      await withMicrosoftRecoveryCursor(
        { cursor: uuidBefore(first), upperBound: third },
        async query => {
          const page = await findRecoverableMicrosoftStoreSourceJobs(query)
          expect(page.sourceIds).toEqual([first])
          expect(page.nextCursor).toBe(second)
          expect(await advanceMicrosoftStoreSourceRecoveryCursor(page, query)).toBe(true)
          const fourth = uuidAfter(third)
          await addRecoveryPurchases(first, [fourth], query)
          const end = await findRecoverableMicrosoftStoreSourceJobs(query)
          expect(end.sourceIds).toEqual([third])
          expect(end.completesSweep).toBe(true)
          expect(await advanceMicrosoftStoreSourceRecoveryCursor(end, query)).toBe(true)
          const restart = await findRecoverableMicrosoftStoreSourceJobs(query)
          expect(restart.previousCursor).toBeNull()
          expect(restart.previousUpperBound).toBeNull()
          expect(restart.sweepUpperBound && restart.sweepUpperBound >= fourth).toBe(true)
        },
      )
    } finally {
      restore()
    }
  })

  it('reuses pending work, skips a same-hour terminal replay, and admits a later observation', async () => {
    const fixture = await createFixture()
    const sourceId = await projectSource(fixture)
    let now = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const unavailable = unavailableClient()

    await reconcileMicrosoftStoreSource({ sourceId })
    const recoveryContext = { userId: fixture.user.id, applicationId: fixture.applicationId }
    const firstPendingId = await expectQueuedRecoveryVerification(recoveryContext)
    await expect(processWithMicrosoftStore(firstPendingId, unavailable)).rejects.toThrow(
      'Microsoft Store API request failed with 503',
    )
    await expect(getMembershipVerification(fixture.user.id, firstPendingId)).resolves.toMatchObject(
      {
        status: 'pending',
      },
    )

    await reconcileMicrosoftStoreSource({ sourceId })
    await expect(processWithMicrosoftStore(firstPendingId, unavailable)).rejects.toThrow(
      'Microsoft Store API request failed with 503',
    )

    await expect(getTestPendingMicrosoftStoreVerification(recoveryContext)).resolves.toBe(
      firstPendingId,
    )
    await expect(getMembershipVerification(fixture.user.id, firstPendingId)).resolves.toMatchObject(
      { status: 'pending', reason_code: null },
    )
    await expect(countTestPendingMicrosoftStoreVerifications(recoveryContext)).resolves.toBe(1)
    expect(unavailable.queryCollections).toHaveBeenCalledTimes(2)

    await processWithMicrosoftStore(firstPendingId, fixture.activeClient)
    await (await memberships.getJob(firstPendingId))?.remove()
    await reconcileMicrosoftStoreSource({ sourceId })
    await expect(memberships.getJob(firstPendingId)).resolves.toBeNull()
    await expect(countTestMicrosoftStoreVerifications(recoveryContext)).resolves.toBe(2)

    now += 60 * 60 * 1000
    await reconcileMicrosoftStoreSource({ sourceId })
    const laterPendingId = await expectQueuedRecoveryVerification(recoveryContext)
    expect(laterPendingId).not.toBe(firstPendingId)
    await processWithMicrosoftStore(laterPendingId, fixture.activeClient)
    await (await memberships.getJob(laterPendingId))?.remove()

    await expect(countTestPendingMicrosoftStoreVerifications(recoveryContext)).resolves.toBe(0)
    await expect(countTestMicrosoftStoreVerifications(recoveryContext)).resolves.toBe(3)
  })

  it('stops a rejected key while leaving the original pair available on malformed renewal', async () => {
    const fixture = await createFixture()
    const sourceId = await projectSource(fixture)
    vi.stubEnv('MICROSOFT_STORE_TENANT_ID', 'renewal-tenant')
    const fetch = vi
      .fn<ReturnType<typeof httpDispatchers.getExternalFetch>>()
      .mockResolvedValueOnce(Response.json({ access_token: 'ticket', expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ key: fixture.evidence.purchase_store_id_key }))
      .mockResolvedValueOnce(
        Response.json({ error: { code: 'InvalidStoreIdKey' } }, { status: 401 }),
      )
    vi.spyOn(httpDispatchers, 'getExternalFetch').mockReturnValue(fetch)
    await expect(renewAndReconcileMicrosoftStoreSource({ sourceId })).rejects.toThrow(
      'Invalid renewed Microsoft Store key claims',
    )
    const pending = await expectQueuedRecoveryVerification({
      userId: fixture.user.id,
      applicationId: fixture.applicationId,
    })
    await renewAndReconcileMicrosoftStoreSource({ sourceId })
    await renewAndReconcileMicrosoftStoreSource({ sourceId })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(fetch.mock.calls[1]?.[1]?.body).toEqual(fetch.mock.calls[2]?.[1]?.body)
    await (await memberships.getJob(pending))?.remove()
  })

  it('keeps a newer client pair committed during renewal', async () => {
    const fixture = await createFixture()
    const sourceId = await projectSource(fixture)
    vi.stubEnv('MICROSOFT_STORE_TENANT_ID', 'race-tenant')
    const options = { userId: fixture.user.id, clientId: fixture.clientId }
    const server = { ...options, expiresAt: new Date(Date.now() + 25 * 86_400_000) }
    const client = {
      ...options,
      now: new Date(Date.now() + 2000),
      expiresAt: new Date(Date.now() + 20 * 86_400_000),
    }
    const collections = createTestMicrosoftStoreIdKey({ ...client, kind: 'collections' })
    const purchase = createTestMicrosoftStoreIdKey({ ...client, kind: 'purchase' })
    const fetch = vi
      .fn<ReturnType<typeof httpDispatchers.getExternalFetch>>()
      .mockResolvedValueOnce(Response.json({ access_token: 'ticket', expires_in: 3600 }))
      .mockResolvedValueOnce(
        Response.json({ key: createTestMicrosoftStoreIdKey({ ...server, kind: 'collections' }) }),
      )
      .mockImplementationOnce(async () => {
        await projectSource({
          ...fixture,
          evidence: {
            ...fixture.evidence,
            collections_store_id_key: collections,
            purchase_store_id_key: purchase,
          },
        })
        return Response.json({
          key: createTestMicrosoftStoreIdKey({ ...server, kind: 'purchase' }),
        })
      })
    vi.spyOn(httpDispatchers, 'getExternalFetch').mockReturnValue(fetch)
    await renewAndReconcileMicrosoftStoreSource({ sourceId })
    const pending = await expectQueuedRecoveryVerification({
      userId: fixture.user.id,
      applicationId: fixture.applicationId,
    })
    const queryCollections = vi.spyOn(fixture.activeClient, 'queryCollections')
    const queryRecurrences = vi.spyOn(fixture.activeClient, 'queryRecurrences')
    await processWithMicrosoftStore(pending, fixture.activeClient)
    expect(queryCollections).toHaveBeenCalledWith(expect.objectContaining({ key: collections }))
    expect(queryRecurrences).toHaveBeenCalledWith(expect.objectContaining({ key: purchase }))
    await (await memberships.getJob(pending))?.remove()
  })

  it('recovers a concrete Store SKU from its lineage when the product mapping is product-wide', async () => {
    const fixture = await createFixture({ mappingSkuId: null, authoritativeSkuId: 'PROVIDER-SKU' })
    const sourceId = await projectSource(fixture)
    const renewedExpiry = new Date(fixture.expiresAt.getTime() + 86_400_000)
    const renewedClient = activeClient({
      productId: fixture.productId,
      skuId: fixture.authoritativeSkuId,
      recurrenceId: fixture.recurrenceId,
      expiresAt: renewedExpiry,
      modifiedAt: new Date(Date.now() + 1_000),
    })
    vi.stubEnv('MICROSOFT_STORE_TENANT_ID', 'tenant')
    vi.stubEnv('MICROSOFT_STORE_CLIENT_SECRET', 'secret')
    const keyOptions = {
      clientId: fixture.clientId,
      userId: fixture.user.id,
      expiresAt: new Date(Date.now() + 25 * 86_400_000),
    }
    const collections = createTestMicrosoftStoreIdKey({ ...keyOptions, kind: 'collections' })
    const purchase = createTestMicrosoftStoreIdKey({ ...keyOptions, kind: 'purchase' })
    const fetch = vi
      .fn<ReturnType<typeof httpDispatchers.getExternalFetch>>()
      .mockResolvedValueOnce(Response.json({ access_token: 'ticket', expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ key: collections }))
      .mockResolvedValueOnce(Response.json({ key: purchase }))
    vi.spyOn(httpDispatchers, 'getExternalFetch').mockReturnValue(fetch)
    const queryRecurrences = vi.spyOn(renewedClient, 'queryRecurrences')
    const queryCollections = vi.spyOn(renewedClient, 'queryCollections')

    await renewAndReconcileMicrosoftStoreSource({ sourceId })
    const recoveryId = await expectQueuedRecoveryVerification({
      userId: fixture.user.id,
      applicationId: fixture.applicationId,
    })
    await processWithMicrosoftStore(recoveryId, renewedClient)
    await (await memberships.getJob(recoveryId))?.remove()

    expect(fetch).toHaveBeenCalledWith(
      'https://collections.mp.microsoft.com/v6.0/b2b/keys/renew',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          serviceTicket: 'ticket',
          key: fixture.evidence.collections_store_id_key,
        }),
      }),
    )
    expect(fetch).toHaveBeenCalledWith(
      'https://purchase.mp.microsoft.com/v6.0/b2b/keys/renew',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          serviceTicket: 'ticket',
          key: fixture.evidence.purchase_store_id_key,
        }),
      }),
    )
    expect(queryCollections).toHaveBeenCalledWith(expect.objectContaining({ key: collections }))
    expect(queryRecurrences).toHaveBeenCalledWith(expect.objectContaining({ key: purchase }))
    expect(queryCollections).toHaveBeenCalledOnce()
    await expect(getMembershipByUserId(fixture.user.id)).resolves.toMatchObject({
      expires_at: renewedExpiry,
    })
    await expect(
      countTestMicrosoftStoreVerifications({
        userId: fixture.user.id,
        applicationId: fixture.applicationId,
      }),
    ).resolves.toBe(2)
    const later = Date.now() + 3_600_000
    vi.spyOn(Date, 'now').mockReturnValue(later)
    await renewAndReconcileMicrosoftStoreSource({ sourceId })
    const next = await expectQueuedRecoveryVerification({
      userId: fixture.user.id,
      applicationId: fixture.applicationId,
    })
    const revoked = activeClient({
      productId: fixture.productId,
      skuId: fixture.authoritativeSkuId,
      recurrenceId: fixture.recurrenceId,
      expiresAt: renewedExpiry,
      modifiedAt: new Date(later),
      revoked: true,
    })
    await processWithMicrosoftStore(next, revoked)
    await (await memberships.getJob(next))?.remove()
    await expect(getMembershipByUserId(fixture.user.id)).resolves.toBeNull()
  })
})

async function expectQueuedRecoveryVerification(context: {
  userId: string
  applicationId: string
}): Promise<string> {
  const verificationId = await getTestPendingMicrosoftStoreVerification(context)
  if (!verificationId) throw new Error('Microsoft Store recovery verification was not admitted')
  await expect(memberships.getJob(verificationId)).resolves.toMatchObject({
    id: verificationId,
    name: 'processMembershipVerification',
    data: { verificationId },
  })
  return verificationId
}
