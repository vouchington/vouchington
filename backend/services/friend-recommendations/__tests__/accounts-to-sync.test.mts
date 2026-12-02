import { beforeAll, describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestOAuthAccount,
  connectTestOAuthAccount,
  setTestOAuthAccountTokens,
  setTestOAuthAccountFriendsSyncedAt,
  setTestOAuthAccountTokenExpiry,
} from '@voucha/test-helpers'
import {
  streamFacebookAccountsToSync,
  streamXAccountsToSync,
  streamGithubAccountsToSync,
  getFriendSyncProviderUserId,
} from '../accounts-to-sync.mts'
import { uuidBefore } from '@voucha/test-helpers/uuid-before'

async function collectStream<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const results: T[] = []
  for await (const item of gen) {
    results.push(item)
  }
  return results
}

describe('streamFacebookAccountsToSync', () => {
  const facebookUserId = `fb_sync_test_${Math.random().toString(36).slice(2, 10)}`
  let accountId: string

  beforeAll(async () => {
    const user = await createTestUser()
    accountId = (await insertTestOAuthAccount('facebook', facebookUserId)).account_id!
    await connectTestOAuthAccount('facebook', user.id, facebookUserId)
    await setTestOAuthAccountTokens('facebook', facebookUserId, { accessToken: 'test_token' })
  })

  it('rejects an unknown runtime provider when reading a linked account', async () => {
    await expect(
      getFriendSyncProviderUserId('unknown' as 'facebook', crypto.randomUUID()),
    ).rejects.toThrow('Unknown friend sync provider')
  })

  it('yields accounts that have never synced', async () => {
    const results = await collectStream(
      streamFacebookAccountsToSync({ afterId: uuidBefore(accountId), upperId: accountId }),
    )
    const ids = results.filter(r => r.eligible).map(r => r.id)
    expect(ids).toContain(accountId)
    await expect(getFriendSyncProviderUserId('facebook', accountId)).resolves.toBe(facebookUserId)
  })

  it('excludes recently synced accounts', async () => {
    await setTestOAuthAccountFriendsSyncedAt('facebook', facebookUserId, 'now')
    const results = await collectStream(
      streamFacebookAccountsToSync({ afterId: uuidBefore(accountId), upperId: accountId }),
    )
    const ids = results.filter(r => r.eligible).map(r => r.id)
    expect(ids).not.toContain(accountId)
  })
})

describe('empty friend account sweep', () => {
  it.each([
    ['facebook', streamFacebookAccountsToSync],
    ['x', streamXAccountsToSync],
    ['github', streamGithubAccountsToSync],
  ] as const)(
    'completes an explicitly empty %s sweep without a cursor',
    async (_provider, stream) => {
      let completed: { rowsRead: number; hasMore: boolean; lastRow?: { id: string } } | undefined
      const rows = await collectStream(
        stream({
          upperId: null,
          onComplete: result => {
            completed = result
          },
        }),
      )
      expect(rows).toEqual([])
      expect(completed).toEqual({ rowsRead: 0, hasMore: false })
    },
  )
})

describe('streamGithubAccountsToSync', () => {
  const githubUserId = `gh_sync_test_${Math.random().toString(36).slice(2, 10)}`
  let accountId: string

  beforeAll(async () => {
    const user = await createTestUser()
    accountId = (await insertTestOAuthAccount('github', githubUserId)).account_id!
    await connectTestOAuthAccount('github', user.id, githubUserId)
    await setTestOAuthAccountTokens('github', githubUserId, { accessToken: 'test_token' })
  })

  it('yields accounts that have never synced', async () => {
    const results = await collectStream(
      streamGithubAccountsToSync({ afterId: uuidBefore(accountId), upperId: accountId }),
    )
    const ids = results.filter(r => r.eligible).map(r => r.id)
    expect(ids).toContain(accountId)
    await expect(getFriendSyncProviderUserId('github', accountId)).resolves.toBe(githubUserId)
  })
})

describe('streamXAccountsToSync', () => {
  const xUserId = `x_sync_test_${Math.random().toString(36).slice(2, 10)}`
  let accountId: string

  beforeAll(async () => {
    const user = await createTestUser()
    accountId = (await insertTestOAuthAccount('x', xUserId)).account_id!
    await connectTestOAuthAccount('x', user.id, xUserId)
    await setTestOAuthAccountTokens('x', xUserId, {
      accessToken: 'test_token',
      refreshToken: 'test_refresh',
    })
  })

  it('yields accounts with valid tokens that have never synced', async () => {
    const results = await collectStream(
      streamXAccountsToSync({ afterId: uuidBefore(accountId), upperId: accountId }),
    )
    const ids = results.filter(r => r.eligible).map(r => r.id)
    expect(ids).toContain(accountId)
    await expect(getFriendSyncProviderUserId('x', accountId)).resolves.toBe(xUserId)
  })

  it('excludes accounts with expired tokens and no refresh token', async () => {
    await setTestOAuthAccountTokenExpiry('x', xUserId, true)
    await setTestOAuthAccountTokens('x', xUserId, { refreshToken: null })
    const results = await collectStream(
      streamXAccountsToSync({ afterId: uuidBefore(accountId), upperId: accountId }),
    )
    const ids = results.filter(r => r.eligible).map(r => r.id)
    expect(ids).not.toContain(accountId)
  })
})
