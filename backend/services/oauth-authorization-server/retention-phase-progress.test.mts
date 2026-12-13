import { describe, expect, it } from 'vitest'
import { beginTransaction } from '@voucha/test-helpers'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { createTestExpiryWindow } from '@voucha/test-helpers/data'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import {
  getTestOAuthRetentionFamilyId,
  getTestOAuthRetentionRowCounts,
  lockTestOAuthRetentionRemainingAccessToken,
  prepareTestOAuthRetentionRows,
} from '@voucha/test-helpers/entities/oauth-retention'
import { createTestApprovedOAuthAuthorization } from '@voucha/test-helpers/services/oauth-authorization-server/test-support'
import {
  deleteExpiredOAuthAuthorizationServerArtifacts,
  exchangeOAuthAuthorizationCode,
  exchangeOAuthRefreshToken,
} from './index.mts'

describe('OAuth retention reserved phase progress', () => {
  it('defers a busy token page and counts only earlier commits until the next run', async () => {
    const owner = await createTestUserDirect()
    const flow = await createTestApprovedOAuthAuthorization(owner)
    const clientId = flow.client.client_id
    await exchangeOAuthAuthorizationCode({
      clientId,
      code: flow.code,
      codeVerifier: flow.verifier,
      redirectUri: flow.redirectUri,
    })
    const window = createTestExpiryWindow()
    await prepareTestOAuthRetentionRows(clientId, {
      expiresAt: window.firstEligibleDate,
      childExpiresAt: window.firstEligibleDate,
      extraRequests: 1,
    })
    const familyId = await getTestOAuthRetentionFamilyId(clientId)
    const cleanup = () =>
      deleteExpiredOAuthAuthorizationServerArtifacts(2, { ...window, maxBatches: 4 })
    await using holder = await beginTransaction()
    expect(await lockTestOAuthRetentionRemainingAccessToken([familyId], holder, holder)).toBe(1)
    const first = await withTestOwnedPostgresWait(
      {
        pool: 'write',
        holderProcessId: await getTestPostgresBackendProcessId(holder),
        lock: { kind: 'transaction' },
        queryMarker: 'deleteOAuthRetentionFamilyTokens',
        releaseHolder: () => holder[Symbol.asyncDispose](),
      },
      async waitForLock => {
        const pending = cleanup()
        await waitForLock(pending)
        return pending
      },
    )
    // Requests committed in batch one. Batch two deleted the code before hitting the held token.
    expect(first).toEqual({ deleted: 2, hasMore: true })
    expect(await getTestOAuthRetentionRowCounts(clientId)).toMatchObject({
      requests: 0,
      codes: 1,
      access: 1,
      refresh: 1,
      families: 1,
    })
    expect((await cleanup()).deleted).toBe(4)
    expect((await getTestOAuthRetentionRowCounts(clientId)).total).toBe(0)
  })

  it('continues a productive refresh chain before redistributing to request backlog', async () => {
    const owner = await createTestUserDirect()
    const family = await createTestApprovedOAuthAuthorization(owner)
    const initial = await exchangeOAuthAuthorizationCode({
      clientId: family.client.client_id,
      code: family.code,
      codeVerifier: family.verifier,
      redirectUri: family.redirectUri,
    })
    const first = await exchangeOAuthRefreshToken({
      clientId: family.client.client_id,
      refreshToken: initial.refresh_token,
    })
    await exchangeOAuthRefreshToken({
      clientId: family.client.client_id,
      refreshToken: first.refresh_token,
    })
    const requests = await createTestApprovedOAuthAuthorization(owner)
    const window = createTestExpiryWindow()
    await prepareTestOAuthRetentionRows(family.client.client_id, {
      expiresAt: window.firstEligibleDate,
      childExpiresAt: window.afterUpperBoundDate,
      only: 'family',
    })
    await prepareTestOAuthRetentionRows(requests.client.client_id, {
      expiresAt: window.firstEligibleDate,
      extraRequests: 15,
      only: 'requests',
    })
    await expect(getTestOAuthRetentionRowCounts(family.client.client_id)).resolves.toMatchObject({
      access: 3,
      refresh: 3,
    })
    const beforeRequests = await getTestOAuthRetentionRowCounts(requests.client.client_id)
    expect(beforeRequests.requests).toBeGreaterThanOrEqual(16)

    const result = await deleteExpiredOAuthAuthorizationServerArtifacts(20, {
      ...window,
      maxBatches: 1,
    })

    const afterFamily = await getTestOAuthRetentionRowCounts(family.client.client_id)
    const remaining = await getTestOAuthRetentionRowCounts(requests.client.client_id)
    expect(result.deleted).toBe(20)
    expect(afterFamily).toMatchObject({ access: 0, refresh: 0, families: 0 })
    expect(remaining.requests).toBeGreaterThan(0)
  })
})
