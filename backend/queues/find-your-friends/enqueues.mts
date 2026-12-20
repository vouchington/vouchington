import { createHash } from 'node:crypto'
import { createBackgroundBulkEnqueue, createBackgroundEnqueue } from '@queues/background/enqueues'
import {
  FRIEND_DISPATCH_JOBS,
  FRIEND_SYNC_JOBS,
  type FriendDispatchProvider,
  type FriendSyncResume,
} from '@queues/background/enqueues/find-your-friends-jobs'
import type { EnqueueReturnType } from '@voucha/types'
import { getFindYourFriendsWorkLimit } from './config.mts'

function syncOptions(id: string) {
  return { deduplication: { id, mode: 'throttle' as const, ttl: 5 * 60_000 } }
}

function syncEnqueues(
  enqueue: (id: string, resume?: FriendSyncResume) => Promise<unknown>,
  enqueueBulk: (ids: string[]) => Promise<unknown>,
) {
  return {
    one: async (id: string): Promise<void> => {
      await enqueue(id)
    },
    resume: async (id: string, resume: FriendSyncResume): Promise<void> => {
      await enqueue(id, resume)
    },
    bulk: async (ids: string[]): Promise<void> => {
      const ENQUEUE_BATCH_SIZE = getFindYourFriendsWorkLimit('enqueue_batch_size')
      if (ids.length === 0) return
      for (let i = 0; i < ids.length; i += ENQUEUE_BATCH_SIZE) {
        const batch = ids.slice(i, i + ENQUEUE_BATCH_SIZE)
        // oxlint-disable-next-line no-await-in-loop -- one batch must settle before the next to bound queue enqueue backpressure
        await enqueueBulk(batch)
      }
    },
  }
}

function accountOptions(provider: FriendDispatchProvider, id: string, resume?: FriendSyncResume) {
  const key = `sync_${provider}__${id}`
  if (!resume) return syncOptions(key)
  // A continuation must not collide with the active sync or a different page.
  const position = createHash('sha256').update(JSON.stringify(resume)).digest('hex')
  return syncOptions(`${key}__resume__${position}`)
}

const enqueueFacebook = createBackgroundEnqueue(FRIEND_SYNC_JOBS.facebook)
const facebookSync = syncEnqueues(
  (id, resume) =>
    enqueueFacebook(
      { facebookAccountId: id, ...(resume ? { resume } : {}) },
      accountOptions('facebook', id, resume),
    ),
  createBackgroundBulkEnqueue(FRIEND_SYNC_JOBS.facebook, (id: string) => ({
    data: { facebookAccountId: id },
    opts: accountOptions('facebook', id),
  })),
)

const enqueueX = createBackgroundEnqueue(FRIEND_SYNC_JOBS.x)
const xSync = syncEnqueues(
  (id, resume) =>
    enqueueX({ xAccountId: id, ...(resume ? { resume } : {}) }, accountOptions('x', id, resume)),
  createBackgroundBulkEnqueue(FRIEND_SYNC_JOBS.x, (id: string) => ({
    data: { xAccountId: id },
    opts: accountOptions('x', id),
  })),
)

const enqueueGithub = createBackgroundEnqueue(FRIEND_SYNC_JOBS.github)
const githubSync = syncEnqueues(
  (id, resume) =>
    enqueueGithub(
      { githubAccountId: id, ...(resume ? { resume } : {}) },
      accountOptions('github', id, resume),
    ),
  createBackgroundBulkEnqueue(FRIEND_SYNC_JOBS.github, (id: string) => ({
    data: { githubAccountId: id },
    opts: accountOptions('github', id),
  })),
)

const enqueueDispatchJobs = {
  facebook: createBackgroundEnqueue(FRIEND_DISPATCH_JOBS.facebook),
  x: createBackgroundEnqueue(FRIEND_DISPATCH_JOBS.x),
  github: createBackgroundEnqueue(FRIEND_DISPATCH_JOBS.github),
} as const satisfies Record<FriendDispatchProvider, unknown>

export const enqueueSyncFacebookFriends = facebookSync.one
export const enqueueSyncXFriends = xSync.one
export const enqueueSyncGithubFriends = githubSync.one
export const enqueueResumeSyncFacebookFriends = facebookSync.resume
export const enqueueResumeSyncXFriends = xSync.resume
export const enqueueResumeSyncGithubFriends = githubSync.resume
export const enqueueBulkSyncFacebookFriends = facebookSync.bulk
export const enqueueBulkSyncXFriends = xSync.bulk
export const enqueueBulkSyncGithubFriends = githubSync.bulk

/** Enqueues one provider's dispatch job; the provider is part of its dedup id. */
export function enqueueDispatchFriendsProvider(
  provider: FriendDispatchProvider,
): EnqueueReturnType {
  return enqueueDispatchJobs[provider](
    {},
    {
      deduplication: { id: `friends-dispatcher:${provider}`, mode: 'simple' },
    },
  )
}
