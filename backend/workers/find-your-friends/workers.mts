import { processRetainedSweep } from '@data-stores/valkey-glide-mq'
import {
  backgroundHandler,
  backgroundDataHandler,
} from '@queues/background/enqueues/define-handler'
import {
  FRIEND_DISPATCH_JOBS,
  FRIEND_DISPATCH_PROVIDERS,
  FRIEND_SYNC_JOBS,
} from '@queues/background/enqueues/find-your-friends-jobs'
import {
  enqueueResumeSyncFacebookFriends,
  enqueueResumeSyncGithubFriends,
  enqueueResumeSyncXFriends,
} from '@queues/find-your-friends/enqueues'
import type { FriendSyncResume } from '@queues/find-your-friends/types'
import { processFriendsProviderDispatch } from './processors.mts'
import { syncFacebookFriends } from '@services/oauth-facebook/friends'
import { syncXFriends } from '@services/oauth-x/friends'
import { syncGithubFriends } from '@services/oauth-github/friends'
import {
  getFriendSyncProviderUserId,
  type FriendSyncProvider,
} from '@services/friend-recommendations/accounts-to-sync'

export const findYourFriendsHandlers = [
  ...FRIEND_DISPATCH_PROVIDERS.map(provider =>
    backgroundHandler(FRIEND_DISPATCH_JOBS[provider], job =>
      processRetainedSweep(job, save => processFriendsProviderDispatch(provider, job.data, save)),
    ),
  ),
  backgroundDataHandler(FRIEND_SYNC_JOBS.facebook, data => {
    if (!data?.facebookAccountId)
      throw new Error('syncFacebookFriends: facebookAccountId is required')
    return syncProviderFriends(
      'facebook',
      data.facebookAccountId,
      data.resume,
      syncFacebookFriends,
      enqueueResumeSyncFacebookFriends,
    )
  }),
  backgroundDataHandler(FRIEND_SYNC_JOBS.x, data => {
    if (!data?.xAccountId) throw new Error('syncXFriends: xAccountId is required')
    return syncProviderFriends(
      'x',
      data.xAccountId,
      data.resume,
      syncXFriends,
      enqueueResumeSyncXFriends,
    )
  }),
  backgroundDataHandler(FRIEND_SYNC_JOBS.github, data => {
    if (!data?.githubAccountId) throw new Error('syncGithubFriends: githubAccountId is required')
    return syncProviderFriends(
      'github',
      data.githubAccountId,
      data.resume,
      syncGithubFriends,
      enqueueResumeSyncGithubFriends,
    )
  }),
]

async function syncProviderFriends(
  provider: FriendSyncProvider,
  accountId: string,
  resume: FriendSyncResume | undefined,
  sync: (providerUserId: string, resume?: FriendSyncResume) => Promise<FriendSyncResume | null>,
  enqueueResume: (accountId: string, resume: FriendSyncResume) => Promise<void>,
): Promise<void> {
  const providerUserId = await getFriendSyncProviderUserId(provider, accountId)
  if (!providerUserId) return
  const continuation = await sync(providerUserId, resume)
  if (continuation) await enqueueResume(accountId, continuation)
}
