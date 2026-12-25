import { describe, expect, it } from 'vitest'
import {
  createTestUserDirect,
  insertTestBlueskyLinkedAccount,
  suspendTestUser,
} from '@voucha/test-helpers'
import { connectTestBlueskyAccountAfterAdmission } from '@voucha/test-helpers/bluesky-connect-fixtures'
import { getBlueskyLinkedAccountForUser } from './connect.mts'

describe('connectBlueskyAccountInLockedTransaction', () => {
  // The session is checked before this function runs. These states can still appear in between.
  it('does not attach an account when the member was suspended', async () => {
    const user = await createTestUserDirect()
    const account = await insertTestBlueskyLinkedAccount({ userId: null, linkingUserId: user.id })
    await suspendTestUser(user.id)

    await expect(connectTestBlueskyAccountAfterAdmission(user.id, account)).rejects.toMatchObject({
      code: 'ACCOUNT_SUSPENDED',
      status: 403,
    })
  })

  it('does not attach an account when the session that began the sign-in is gone', async () => {
    const user = await createTestUserDirect()
    const account = await insertTestBlueskyLinkedAccount({
      userId: null,
      linkingUserId: user.id,
      initiatingSessionId: null,
    })

    await expect(connectTestBlueskyAccountAfterAdmission(user.id, account)).rejects.toMatchObject({
      status: 409,
    })
    expect(await getBlueskyLinkedAccountForUser(user.id)).toBeNull()
  })
})
