import { randomInt, randomUUID } from 'node:crypto'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { closeAndUnregisterGlideMQInstance } from '@data-stores/valkey-glide-mq'
import {
  connectTestOAuthAccount,
  createTestUser,
  deleteTestOAuthAccount,
  getTestOAuthAccountFriendsSyncedAt,
  insertTestOAuthAccount,
  setTestOAuthAccountTokens,
} from '@voucha/test-helpers'
import { getOAuthAccountByProviderUserId } from '@services/oauth-accounts/connect'
import { connectOAuthAccountFlow } from '@services/oauth/flows'
import {
  enqueueSyncFacebookFriends,
  enqueueSyncGithubFriends,
  enqueueSyncXFriends,
} from '@queues/find-your-friends/enqueues'
import { background } from '@queues/background/queues'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { oauthGithubWorkConfig } from '@services/oauth-github/work-limits'
import { findYourFriendsHandlers } from '@workers/find-your-friends/workers'
import { createBackgroundWorker } from '../workers/create-worker.mts'

const worker = createBackgroundWorker({
  handlers: findYourFriendsHandlers,
  domains: ['find-your-friends'],
})

const fetchSpy = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock<typeof import('undici/index.js')>(import('undici/index.js'), async importOriginal => ({
  ...(await importOriginal<typeof import('undici/index.js')>()),
  fetch: fetchSpy,
}))

const providers = [
  {
    provider: 'facebook',
    jobName: 'find-your-friends.syncFacebookFriends',
    accountIdKey: 'facebookAccountId',
    orderingKey: 'find-your-friends:sync_facebook',
    enqueue: enqueueSyncFacebookFriends,
    response: { data: [] },
    endpoint: 'https://graph.facebook.com/',
  },
  {
    provider: 'x',
    jobName: 'find-your-friends.syncXFriends',
    accountIdKey: 'xAccountId',
    orderingKey: 'find-your-friends:sync_x',
    enqueue: enqueueSyncXFriends,
    response: { data: [] },
    endpoint: 'https://api.x.com/2/users/',
  },
  {
    provider: 'github',
    jobName: 'find-your-friends.syncGithubFriends',
    accountIdKey: 'githubAccountId',
    orderingKey: 'find-your-friends:sync_github',
    enqueue: enqueueSyncGithubFriends,
    response: [],
    endpoint: 'https://api.github.com/user/following',
  },
] as const

describe('friend sync worker account identities', () => {
  afterEach(() => {
    fetchSpy.mockReset()
    vi.restoreAllMocks()
  })
  afterAll(() => closeAndUnregisterGlideMQInstance(worker))

  it('enqueues an internal X account UUID when an external X identity connects', async () => {
    const owner = await createTestUser()
    const providerUserId = String(randomInt(1_000_000_000, 2_000_000_000))
    const account = await insertTestOAuthAccount('x', providerUserId)
    if (!account.account_id) throw new Error('Expected an X account UUID')
    const add = vi.spyOn(background, 'add')

    await connectOAuthAccountFlow({
      provider: 'x',
      currentUserId: owner.id,
      prepared: { persist: async () => account },
    })

    expect(await getOAuthAccountByProviderUserId('x', providerUserId)).toMatchObject({
      account_id: account.account_id,
      user_id: owner.id,
    })
    expect(add).toHaveBeenCalledWith(
      'find-your-friends.syncXFriends',
      { xAccountId: account.account_id },
      expect.objectContaining({
        ordering: expect.objectContaining({ key: 'find-your-friends:sync_x' }),
      }),
    )
  })

  for (const config of providers) {
    it(`resolves a ${config.provider} UUID to its external identity before syncing`, async () => {
      const owner = await createTestUser()
      const providerUserId =
        config.provider === 'facebook'
          ? `fb-${randomUUID()}`
          : String(randomInt(1_000_000_000, 2_000_000_000))
      const account = await insertTestOAuthAccount(config.provider, providerUserId)
      if (!account.account_id) throw new Error(`Expected a ${config.provider} account UUID`)
      await connectTestOAuthAccount(config.provider, owner.id, providerUserId)
      await setTestOAuthAccountTokens(config.provider, providerUserId, {
        accessToken: `test-${config.provider}-${randomUUID()}`,
      })
      fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify(config.response)))

      const add = vi.spyOn(background, 'add')
      await config.enqueue(account.account_id)
      const isX = config.provider === 'x'
      expect(add).toHaveBeenCalledWith(
        config.jobName,
        { [config.accountIdKey]: account.account_id },
        expect.objectContaining({
          priority: 10,
          ordering: {
            key: config.orderingKey,
            concurrency: isX ? 2 : 5,
            rateLimit: isX ? { max: 1, duration: 2000 } : { max: 5, duration: 1000 },
          },
          deduplication: {
            id: `sync_${config.provider}__${account.account_id}`,
            mode: 'throttle',
            ttl: 300000,
          },
        }),
      )

      expect(fetchSpy).toHaveBeenCalledTimes(1)
      const expectedUrl =
        config.provider === 'x' ? `/users/${providerUserId}/following` : config.endpoint
      expect(String(fetchSpy.mock.calls[0]?.[0])).toContain(expectedUrl)
      expect(await getTestOAuthAccountFriendsSyncedAt(config.provider, providerUserId)).toBeTruthy()
    })

    it(`rejects a ${config.provider} sync job without an account UUID`, async () => {
      await expect(
        background.add(config.jobName, {} as never, {
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: true,
          ordering: { key: config.orderingKey },
        }),
      ).rejects.toThrow(`${config.jobName.split('.')[1]}: ${config.accountIdKey} is required`)
      expect(fetchSpy).not.toHaveBeenCalled()
    })
  }

  it('ignores a deleted account generation instead of calling the provider', async () => {
    const owner = await createTestUser()
    const providerUserId = String(randomInt(1_000_000_000, 2_000_000_000))
    const account = await insertTestOAuthAccount('github', providerUserId)
    if (!account.account_id) throw new Error('Expected a GitHub account UUID')
    await connectTestOAuthAccount('github', owner.id, providerUserId)
    await setTestOAuthAccountTokens('github', providerUserId, {
      accessToken: `test-github-${randomUUID()}`,
    })
    await deleteTestOAuthAccount('github', providerUserId)

    await enqueueSyncGithubFriends(account.account_id)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('enqueues a continuation job when the page cap is reached', async () => {
    const owner = await createTestUser()
    const providerUserId = String(randomInt(1_000_000_000, 2_000_000_000))
    const account = await insertTestOAuthAccount('github', providerUserId)
    if (!account.account_id) throw new Error('Expected a GitHub account UUID')
    await connectTestOAuthAccount('github', owner.id, providerUserId)
    await setTestOAuthAccountTokens('github', providerUserId, {
      accessToken: `test-github-${randomUUID()}`,
    })
    const restore = overrideDynamicConfigFieldsForTest(oauthGithubWorkConfig, {
      max_provider_pages_per_run: 1,
    })
    const originalAdd = background.add
    // Capture the continuation instead of running it in the background.
    const add = vi
      .spyOn(background, 'add')
      .mockImplementation((name, data, opts) =>
        'resume' in (data as object)
          ? Promise.resolve(null)
          : Reflect.apply(originalAdd, background, [name, data, opts]),
      )
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify([]), {
        headers: {
          Link: '<https://api.github.com/user/following?per_page=100&page=2>; rel="next"',
        },
      }),
    )
    try {
      await enqueueSyncGithubFriends(account.account_id)
    } finally {
      restore()
    }

    expect(add).toHaveBeenCalledWith(
      'find-your-friends.syncGithubFriends',
      expect.objectContaining({
        githubAccountId: account.account_id,
        resume: expect.objectContaining({ phase: 'pages', cursor: '2' }),
      }),
      expect.objectContaining({
        ordering: expect.objectContaining({ key: 'find-your-friends:sync_github' }),
        // The suffix keeps the queue from dropping the continuation as a duplicate of the
        // active sync, whose ID is the same string without it.
        deduplication: expect.objectContaining({
          id: expect.stringMatching(
            new RegExp(`^sync_github__${account.account_id}__resume__[0-9a-f]{64}$`),
          ),
        }),
      }),
    )
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(await getTestOAuthAccountFriendsSyncedAt('github', providerUserId)).toBeNull()
  })

  for (const name of [
    'find-your-friends.dispatchFacebookFriends',
    'find-your-friends.dispatchXFriends',
    'find-your-friends.dispatchGithubFriends',
  ] as const) {
    it(`saves dispatcher progress on the ${name} job`, async () => {
      const job = await background.add(
        name,
        { sweepStartedAt: new Date().toISOString(), upperId: null } as never,
        { attempts: 1, ordering: { key: 'find-your-friends:dispatch_friends' } },
      )

      expect((await background.getJob(job!.id))?.data).toMatchObject({ upperId: null })
      expect(fetchSpy).not.toHaveBeenCalled()
    })
  }
})
