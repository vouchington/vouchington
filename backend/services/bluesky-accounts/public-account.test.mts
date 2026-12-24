import { describe, expect, it } from 'vitest'
import {
  createTestUserDirect,
  deleteTestBlueskyLinkedAccount,
  insertTestBlueskyLinkedAccount,
  suspendTestUser,
} from '@voucha/test-helpers'
import { unlinkTestBlueskyAccount } from '@voucha/test-helpers/bluesky-native-completion-fixtures'
import { invalidate } from '@services/entity-cache/invalidate'
import { getPublicBlueskyAccount } from './public-account.mts'

describe('getPublicBlueskyAccount', () => {
  it('returns the DID and handle until the account is unlinked', async () => {
    const user = await createTestUserDirect()
    const linked = await insertTestBlueskyLinkedAccount({
      userId: user.id,
      handle: 'alice.bsky.social',
    })

    await expect(getPublicBlueskyAccount(user.id)).resolves.toEqual({
      did: linked.bluesky_did,
      handle: 'alice.bsky.social',
    })
    await unlinkTestBlueskyAccount(user.id)
    await invalidate.users(user.id)
    await expect(getPublicBlueskyAccount(user.id)).resolves.toBeNull()
  })

  it('is repaired by a second unlink when the first one did not evict it', async () => {
    const user = await createTestUserDirect()
    const linked = await insertTestBlueskyLinkedAccount({
      userId: user.id,
      handle: 'carol.bsky.social',
    })
    await expect(getPublicBlueskyAccount(user.id)).resolves.not.toBeNull()
    await deleteTestBlueskyLinkedAccount(linked.bluesky_did)

    await expect(unlinkTestBlueskyAccount(user.id)).rejects.toMatchObject({ status: 404 })
    await expect(getPublicBlueskyAccount(user.id)).resolves.toBeNull()
  })

  it('hides an account whose handle Bluesky could not verify', async () => {
    const user = await createTestUserDirect()
    await insertTestBlueskyLinkedAccount({ userId: user.id, handle: null })

    await expect(getPublicBlueskyAccount(user.id)).resolves.toBeNull()
  })

  it('hides the account of a suspended member', async () => {
    const user = await createTestUserDirect()
    await insertTestBlueskyLinkedAccount({ userId: user.id, handle: 'bob.bsky.social' })
    await suspendTestUser(user.id)

    await expect(getPublicBlueskyAccount(user.id)).resolves.toBeNull()
  })
})
