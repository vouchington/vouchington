import { describe, expect, it } from 'vitest'
import { v7 } from 'uuid'
import { createTestUser } from '@voucha/test-helpers'
import {
  ensureTestBlueskyLinkAuthorization,
  getTestBlueskyLinkedAccountRow,
  insertTestBlueskyLinkedAccount,
} from '@voucha/test-helpers/entities/bluesky-linked-accounts'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { deleteUserAndDrainForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { claimBlueskyIdentity } from '@services/bluesky-accounts/claim-identity'
import { getBlueskyLinkAuthorizationForCallbackFromPrimary } from '@services/bluesky-accounts/link-authorization'

describe('deleteUser while another member replaces the Bluesky sign-in', () => {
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
})
