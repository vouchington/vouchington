import { createTestReAuthenticationClaim } from '@voucha/test-helpers/re-authentication'
import { deleteOwnAccount } from '../delete.mts'
import { describe, expect, it } from 'vitest'
import {
  createTestExpiryWindow,
  createTestUser,
  getTestPostgresBackendProcessId,
  softDeleteUser,
  suspendTestUser,
} from '@voucha/test-helpers'
import {
  ensureTestBlueskyLinkAuthorization,
  getTestBlueskyCompletionProofVerifier,
  getTestBlueskyLinkAuthorizationRow,
  getTestBlueskyLinkedAccountRow,
  insertTestBlueskyLinkedAccount,
  insertTestBlueskyLinkCompletion,
  testBlueskyLinkCompletionExists,
  setTestBlueskyLinkCompletionExpiresAt,
} from '@voucha/test-helpers/entities/bluesky-linked-accounts'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import {
  createTestPostgresMultiWait,
  type TestPostgresMultiWaitAction,
} from '@voucha/test-helpers/postgres-multi-client-lock-observer'
import { createNativeBlueskyLinkCompletion } from '@voucha/test-helpers/bluesky-native-completion-fixtures'
import { createTestAccountChangeActor } from '@voucha/test-helpers/account-change'
import { finalizeNativeBlueskyAccountLink } from '@services/bluesky-accounts'
import { claimBlueskyIdentity } from '@services/bluesky-accounts/claim-identity'
import { getBlueskyLinkAuthorizationForCallbackFromPrimary } from '@services/bluesky-accounts/link-authorization'
import { v7 } from 'uuid'
import {
  deleteUserAndDrainForTest,
  drainUserDeletionForTest,
  deleteUserForTest,
} from '@voucha/test-helpers/services/users/delete-test-support'
import { getPrivateUserByAny } from '../get.mts'
import { cleanupExpiredBlueskyLinkCompletions } from '../../data-retention/cleanup-bluesky.mts'

describe('deleteUser Bluesky cleanup', () => {
  it('preserves another user attached to a DID referenced by a stale completion', async () => {
    const deletingUser = await createTestUser()
    const linkedUser = await createTestUser()
    const linked = await insertTestBlueskyLinkedAccount({ userId: linkedUser.id })
    const staleFlowId = linked.link_authorization_id
    await insertTestBlueskyLinkCompletion({
      flowId: staleFlowId,
      userId: deletingUser.id,
      did: linked.bluesky_did,
      claimOwnership: false,
    })

    await deleteUserAndDrainForTest(deletingUser, deletingUser)

    expect(await getTestBlueskyLinkedAccountRow(linked.bluesky_did)).toMatchObject({
      user_id: linkedUser.id,
      link_authorization_id: linked.link_authorization_id,
    })
    expect(await testBlueskyLinkCompletionExists(staleFlowId)).toBe(false)
  })

  it('allows only one native flow to own a shared DID', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const flowIds = [v7(), v7()] as const
    const pending = await insertTestBlueskyLinkedAccount({
      userId: null,
      handle: null,
      linkingUserId: firstUser.id,
      authorizationId: flowIds[0],
      nativeFlowId: flowIds[0],
    })

    const results = await Promise.allSettled(
      [firstUser, secondUser].map((user, index) =>
        createNativeBlueskyLinkCompletion({
          flowId: flowIds[index]!,
          userId: user.id,
          did: pending.bluesky_did,
        }),
      ),
    )

    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    const rejection = results.find(result => result.status === 'rejected')
    expect(rejection).toMatchObject({ status: 'rejected', reason: { status: 409 } })
    const winningIndex = results.findIndex(result => result.status === 'fulfilled')
    expect(winningIndex).toBe(0)
    expect(await getTestBlueskyLinkedAccountRow(pending.bluesky_did)).toMatchObject({
      user_id: null,
      link_authorization_id: flowIds[winningIndex],
    })
    expect(await testBlueskyLinkCompletionExists(flowIds[winningIndex]!)).toBe(true)
    expect(await testBlueskyLinkCompletionExists(flowIds[1 - winningIndex]!)).toBe(false)
  })

  it('removes the claimed account when completion creation finds a deleted user', async () => {
    const user = await createTestUser()
    const flowId = v7()
    const pending = await insertTestBlueskyLinkedAccount({
      userId: null,
      handle: null,
      linkingUserId: user.id,
      authorizationId: flowId,
      nativeFlowId: flowId,
    })
    await softDeleteUser(user.id)

    await expect(
      createNativeBlueskyLinkCompletion({
        flowId,
        userId: user.id,
        did: pending.bluesky_did,
      }),
    ).rejects.toMatchObject({ status: 404 })
    expect(await getTestBlueskyLinkedAccountRow(pending.bluesky_did)).toBeNull()
    expect(await testBlueskyLinkCompletionExists(flowId)).toBe(false)
    expect(await getTestBlueskyLinkAuthorizationRow(flowId)).toMatchObject({
      status: 'rejected',
    })
  })

  it('removes the claimed account when completion creation finds a suspended user', async () => {
    const user = await createTestUser()
    const flowId = v7()
    const pending = await insertTestBlueskyLinkedAccount({
      userId: null,
      handle: null,
      linkingUserId: user.id,
      authorizationId: flowId,
      nativeFlowId: flowId,
    })
    await suspendTestUser(user.id)

    await expect(
      createNativeBlueskyLinkCompletion({
        flowId,
        userId: user.id,
        did: pending.bluesky_did,
      }),
    ).rejects.toMatchObject({ status: 403, code: 'ACCOUNT_SUSPENDED' })
    expect(await getTestBlueskyLinkedAccountRow(pending.bluesky_did)).toBeNull()
    expect(await testBlueskyLinkCompletionExists(flowId)).toBe(false)
  })

  it('serializes deletion against native completion creation', async () => {
    const user = await createTestUser()
    const flowId = v7()
    const pending = await insertTestBlueskyLinkedAccount({
      userId: null,
      handle: null,
      linkingUserId: user.id,
      authorizationId: flowId,
      nativeFlowId: flowId,
    })

    const [deletion, creation] = await Promise.allSettled([
      deleteUserForTest(user, user),
      createNativeBlueskyLinkCompletion({
        flowId,
        userId: user.id,
        did: pending.bluesky_did,
      }),
    ])

    expect(deletion.status).toBe('fulfilled')
    if (deletion.status === 'fulfilled') await drainUserDeletionForTest(deletion.value)
    const creationStatus = creation.status === 'fulfilled' ? 201 : creation.reason?.status
    expect([201, 404]).toContain(creationStatus)
    expect(await getPrivateUserByAny(user.id)).toBeNull()
    expect(await getTestBlueskyLinkedAccountRow(pending.bluesky_did)).toBeNull()
    expect(await testBlueskyLinkCompletionExists(flowId)).toBe(false)
  })

  it('removes linked and pending accounts', async () => {
    const user = await createTestUser()
    const linked = await insertTestBlueskyLinkedAccount({ userId: user.id })
    const flowId = v7()
    const pending = await insertTestBlueskyLinkedAccount({
      userId: null,
      linkingUserId: user.id,
      authorizationId: flowId,
      nativeFlowId: flowId,
    })
    await createNativeBlueskyLinkCompletion({
      flowId,
      userId: user.id,
      did: pending.bluesky_did,
    })

    await deleteUserAndDrainForTest(user, user)

    expect(await getPrivateUserByAny(user.id)).toBeNull()
    expect(await getTestBlueskyLinkedAccountRow(linked.bluesky_did)).toBeNull()
    expect(await getTestBlueskyLinkedAccountRow(pending.bluesky_did)).toBeNull()
    expect(await testBlueskyLinkCompletionExists(flowId)).toBe(false)
  })

  it('keeps a sign-in that replaced an expired one while the deletion ran', async () => {
    const [deletingUser, otherUser] = await Promise.all([createTestUser(), createTestUser()])
    const expired = await insertTestBlueskyLinkedAccount({
      userId: null,
      linkingUserId: deletingUser.id,
      authorizationExpiresAt: new Date(Date.now() - 1000),
    })
    const authorizationId = v7()
    await ensureTestBlueskyLinkAuthorization({ authorizationId, userId: otherUser.id })
    const authorization = await getBlueskyLinkAuthorizationForCallbackFromPrimary(authorizationId)
    let replaced = false
    const restore = afterPostgresTransactionQueryForTest(
      '/* deleteBlueskyDataForUserBatch:accounts */',
      values => !replaced && values.includes(deletingUser.id),
      async () => {
        replaced = true
        await claimBlueskyIdentity(authorization, { did: expired.bluesky_did, handle: null })
      },
    )
    try {
      await deleteUserAndDrainForTest(deletingUser, deletingUser)
    } finally {
      restore()
    }

    expect(replaced).toBe(true)
    expect(await getTestBlueskyLinkedAccountRow(expired.bluesky_did)).toMatchObject({
      link_authorization_id: authorizationId,
    })
  })

  it('rejects native completion after the user deletion commits', async () => {
    const user = await createTestUser()
    const actor = await createTestAccountChangeActor(user.id)
    const flowId = v7()
    const pending = await insertTestBlueskyLinkedAccount({
      userId: null,
      linkingUserId: user.id,
      authorizationId: flowId,
      nativeFlowId: flowId,
      initiatingSessionId: actor.session.sid,
    })
    const token = await createNativeBlueskyLinkCompletion({
      flowId,
      userId: user.id,
      did: pending.bluesky_did,
    })

    const deletion = await deleteUserForTest(user, user)
    await drainUserDeletionForTest(deletion)
    await expect(
      finalizeNativeBlueskyAccountLink(
        user.id,
        actor.session,
        flowId,
        token,
        getTestBlueskyCompletionProofVerifier(flowId),
        () => new Date(),
      ),
    ).rejects.toMatchObject({ status: 404 })
    expect(await getPrivateUserByAny(user.id)).toBeNull()
    expect(await getTestBlueskyLinkedAccountRow(pending.bluesky_did)).toBeNull()
    expect(await testBlueskyLinkCompletionExists(flowId)).toBe(false)
  })

  it('serializes expired completion cleanup and user deletion on the same first lock', async () => {
    const user = await createTestUser()
    const claim = await createTestReAuthenticationClaim(user.id)
    const window = createTestExpiryWindow()
    const flowId = v7()
    const pending = await insertTestBlueskyLinkedAccount({
      userId: null,
      linkingUserId: user.id,
      authorizationId: flowId,
      nativeFlowId: flowId,
    })
    await insertTestBlueskyLinkCompletion({
      flowId,
      userId: user.id,
      did: pending.bluesky_did,
    })
    await setTestBlueskyLinkCompletionExpiresAt(flowId, window.firstEligibleDate)
    await using waits = await createTestPostgresMultiWait()
    let deletionWait:
      | TestPostgresMultiWaitAction<Awaited<ReturnType<typeof deleteOwnAccount>>>
      | undefined
    const restore = afterPostgresTransactionQueryForTest(
      '/* lockUsersForShare */',
      values => values.some(value => Array.isArray(value) && value.includes(user.id)),
      async transaction => {
        deletionWait = await waits.start(
          {
            pool: 'write',
            holderProcessId: await getTestPostgresBackendProcessId(transaction),
            lock: { kind: 'transaction' },
            queryMarker: 'deleteUser:lockUserRow',
            releaseHolder: async () => {},
          },
          () => deleteOwnAccount(claim),
        )
        await deletionWait.waitForLock()
      },
    )
    try {
      await cleanupExpiredBlueskyLinkCompletions({
        batchSize: 1,
        maxBatches: window.maxBatches,
        lowerBoundDate: window.lowerBoundDate,
        now: window.now,
      })
    } finally {
      restore()
    }
    if (!deletionWait) throw new Error('Expired completion cleanup did not acquire the user lock')
    const attempt = await deletionWait.operation
    await drainUserDeletionForTest(attempt)

    expect(await getPrivateUserByAny(user.id)).toBeNull()
    expect(await getTestBlueskyLinkedAccountRow(pending.bluesky_did)).toBeNull()
    expect(await testBlueskyLinkCompletionExists(flowId)).toBe(false)
  })
})
