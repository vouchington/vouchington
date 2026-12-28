import { randomInt } from 'node:crypto'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  acquireTestFriendRowLock,
  connectTestOAuthAccount,
  countTestFriends,
  createRandomString,
  createTestUser,
  createTestUserDirect,
  getTestFriend,
  getTestOAuthAccountFriendsSyncedAt,
  insertTestFriends,
  createRandomTestProviderUserId,
  insertTestOAuthAccount,
  setTestOAuthAccountAccessToken,
  softDeleteUser,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { getOauthGithubWorkLimit, oauthGithubWorkConfig } from '../work-limits.mts'
import { syncGithubFriends } from '../friends.mts'
import { finalizeGithubFriendSync } from '../friends-persistence.mts'
import { disconnectOAuthAccount } from '../../my/oauth-account.mts'
import { connectOAuthAccountToUser } from '../../oauth-accounts/connect.mts'

const fetchSpy = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock<typeof import('undici/index.js')>(import('undici/index.js'), async () => {
  const actual = await vi.importActual<typeof import('undici/index.js')>('undici/index.js')
  return { ...actual, fetch: fetchSpy }
})

describe('syncGithubFriends batching', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    fetchSpy.mockReset()
  })

  it('discards a provider response fetched before unlink and same-user relink', async () => {
    const user = await createTestUser()
    const providerUserId = String(randomInt(1_000_000_000, 2 ** 47))
    await insertTestOAuthAccount('github', providerUserId, null)
    await connectTestOAuthAccount('github', user.id, providerUserId)
    await setTestOAuthAccountAccessToken('github', providerUserId, 'fake-access-token')
    const staleFriendId = randomGithubId()
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      headers: new Headers(),
      json: async () => {
        await disconnectOAuthAccount(user.id, 'github')
        await connectOAuthAccountToUser('github', user.id, providerUserId)
        return [{ id: staleFriendId, login: 'stale-friend' }]
      },
    })

    await syncGithubFriends(providerUserId)
    expect(await getTestFriend('github', providerUserId, String(staleFriendId))).toEqual([])
    expect(await getTestOAuthAccountFriendsSyncedAt('github', providerUserId)).toBeNull()
  })

  it('keeps a committed page and discards the next page after owner deletion', async () => {
    const { providerUserId, userId } = await createGithubSyncAccount()
    const firstFriendId = randomGithubId()
    const secondFriendId = randomGithubId()
    fetchSpy
      .mockResolvedValueOnce(
        githubResponse(
          [{ id: firstFriendId, login: 'first-friend' }],
          '<https://api.github.com/user/following?per_page=100&page=2>; rel="next"',
        ),
      )
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers(),
        json: async () => {
          await expect(
            getTestFriend('github', providerUserId, String(firstFriendId)),
          ).resolves.toHaveLength(1)
          await softDeleteUser(userId)
          return [{ id: secondFriendId, login: 'second-friend' }]
        },
      })

    await expect(syncGithubFriends(providerUserId)).resolves.toBeNull()
    await expect(
      getTestFriend('github', providerUserId, String(firstFriendId)),
    ).resolves.toHaveLength(1)
    await expect(getTestFriend('github', providerUserId, String(secondFriendId))).resolves.toEqual(
      [],
    )
    await expect(getTestOAuthAccountFriendsSyncedAt('github', providerUserId)).resolves.toBeNull()
  })

  it('commits each bounded stale-row cleanup page separately', async () => {
    const { accountId, providerUserId, userId } = await createGithubSyncAccount()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(oauthGithubWorkConfig, { friend_mutation_batch_size: 3 }),
    )
    const friendIds = makeFriendIds(
      'github-stale',
      getOauthGithubWorkLimit('friend_mutation_batch_size') + 1,
    )
    await insertTestFriends('github', providerUserId, friendIds)
    const rowLock = await acquireTestFriendRowLock('github', providerUserId, friendIds.at(-1)!)
    const secondStalePage = Promise.withResolvers<void>()
    let staleReads = 0
    const sync = finalizeGithubFriendSync(
      accountId,
      userId,
      new Date(Date.now() + 60_000).toISOString(),
      {
        onStaleFriendPage(page) {
          if (page.length === 0) return
          staleReads += 1
          if (staleReads === 2) secondStalePage.resolve()
        },
      },
    )
    try {
      await secondStalePage.promise
      await expect(countTestFriends('github', providerUserId)).resolves.toBe(1)
    } finally {
      await rowLock.release()
    }
    await expect(sync).resolves.toBeNull()
    await expect(countTestFriends('github', providerUserId)).resolves.toBe(0)
  })
})

async function createGithubSyncAccount(): Promise<{
  accountId: string
  providerUserId: string
  userId: string
}> {
  const providerUserId = String(randomInt(1_000_000_000, 2 ** 47))
  const user = await createTestUserDirect()
  const account = await insertTestOAuthAccount('github', providerUserId, null)
  if (!account.account_id) throw new Error('GitHub account fixture is missing its UUID')
  await connectTestOAuthAccount('github', user.id, providerUserId)
  await setTestOAuthAccountAccessToken('github', providerUserId, 'fake-access-token')
  return { accountId: account.account_id, providerUserId, userId: user.id }
}

function githubResponse(users: Array<{ id: number; login: string }>, link?: string): Response {
  return new Response(JSON.stringify(users), {
    status: 200,
    headers: link ? { Link: link } : undefined,
  })
}

function randomGithubId(): number {
  return Number(createRandomTestProviderUserId())
}

function makeFriendIds(prefix: string, count: number): string[] {
  const suffix = createRandomString(10)
  return Array.from(
    { length: count },
    (_, index) => `${prefix}-${suffix}-${String(index).padStart(4, '0')}`,
  )
}
