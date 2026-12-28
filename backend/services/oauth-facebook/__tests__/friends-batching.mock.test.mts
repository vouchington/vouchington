import { afterEach, describe, it, vi } from 'vitest'
import {
  assertBoundedStaleFriendCleanup,
  assertFriendsPageCommitsBeforeOwnerDeletion,
} from '@voucha/test-helpers/services/oauth/friends-batch-sync'
import { oauthFacebookWorkConfig } from '../work-limits.mts'
import { syncFacebookFriends } from '../friends.mts'

const fetchSpy = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock<typeof import('undici/index.js')>(import('undici/index.js'), async () => {
  const actual = await vi.importActual<typeof import('undici/index.js')>('undici/index.js')
  return { ...actual, fetch: fetchSpy }
})

describe('syncFacebookFriends batching', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    fetchSpy.mockReset()
  })

  it('keeps a committed page and discards the next page after owner deletion', async () => {
    await assertFriendsPageCommitsBeforeOwnerDeletion({
      provider: 'facebook',
      providerUserIdPrefix: 'fb-batch-',
      firstFriendIdPrefix: 'fb-first-',
      secondFriendIdPrefix: 'fb-second-',
      syncFriends: syncFacebookFriends,
      fetchSpy,
      firstPage: friendId => ({
        data: [{ id: friendId, name: 'First Friend' }],
        paging: { cursors: { after: 'next-page' }, next: 'next-page' },
      }),
      secondPage: friendId => ({
        data: [{ id: friendId, name: 'Second Friend' }],
        paging: {},
      }),
    })
  })

  it('commits each bounded stale-row cleanup page separately', async () => {
    await assertBoundedStaleFriendCleanup({
      provider: 'facebook',
      providerUserIdPrefix: 'fb-batch-',
      staleFriendIdPrefix: 'fb-stale',
      syncFriends: syncFacebookFriends,
      fetchSpy,
      workConfig: oauthFacebookWorkConfig,
      emptyPage: { data: [], paging: {} },
    })
  })
})
