import { PRIORITY_DISPATCH, PRIORITY_TASK } from '../config.mts'
import { defineBackgroundDomain, defineBackgroundJob } from './define-job.mts'

export const FIND_YOUR_FRIENDS_DOMAIN = defineBackgroundDomain({
  domain: 'find-your-friends',
  workerConcurrency: 5,
  deferral: 'job',
})

export type FriendDispatchProvider = 'facebook' | 'x' | 'github'

/** One provider's fixed sweep window and the account id cursor where its walk continues. */
export type FriendsDispatchData = {
  sweepStartedAt?: string
  upperId?: string | null
  afterId?: string
}

/** Where one friend sync run stopped; the follow-up job resumes the same sync under the same start time. */
export type FriendSyncResume = {
  phase: 'pages' | 'finalize'
  syncStartTime: string
  /** Pages phase: Facebook after cursor, GitHub page number, X pagination token. Finalize phase: last deleted stale friend id. */
  cursor?: string
}

/** Each provider's dispatch walks its own accounts as its own job. */
export const FRIEND_DISPATCH_PROVIDERS = [
  'facebook',
  'x',
  'github',
] as const satisfies readonly FriendDispatchProvider[]

export const FIND_YOUR_FRIENDS_RATE_LIMITS = {
  sync_facebook: { max: 5, duration: 1_000 }, // 5 job starts per second
  sync_x: { max: 1, duration: 2_000 }, // 1 job start per 2 seconds (tight provider limits)
  sync_github: { max: 5, duration: 1_000 }, // 5 job starts per second
} as const

const defaults = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 5000, jitter: 0.5 },
  removeOnComplete: 100,
  removeOnFail: 100,
}

function dispatch(name: string) {
  return {
    schedulerId: name,
    ...defineBackgroundJob<FriendsDispatchData>(FIND_YOUR_FRIENDS_DOMAIN, {
      ...defaults,
      name,
      priority: PRIORITY_DISPATCH,
      ordering: { key: 'find-your-friends:dispatch_friends' },
    }),
  }
}

export const FRIEND_DISPATCH_JOBS = {
  facebook: dispatch('dispatchFacebookFriends'),
  x: dispatch('dispatchXFriends'),
  github: dispatch('dispatchGithubFriends'),
}

export const FRIEND_SYNC_JOBS = {
  facebook: defineBackgroundJob<{ facebookAccountId: string; resume?: FriendSyncResume }>(
    FIND_YOUR_FRIENDS_DOMAIN,
    {
      ...defaults,
      name: 'syncFacebookFriends',
      priority: PRIORITY_TASK,
      ordering: {
        key: 'find-your-friends:sync_facebook',
        rateLimit: FIND_YOUR_FRIENDS_RATE_LIMITS.sync_facebook,
      },
    },
  ),
  x: defineBackgroundJob<{ xAccountId: string; resume?: FriendSyncResume }>(
    FIND_YOUR_FRIENDS_DOMAIN,
    {
      ...defaults,
      name: 'syncXFriends',
      priority: PRIORITY_TASK,
      ordering: {
        key: 'find-your-friends:sync_x',
        rateLimit: FIND_YOUR_FRIENDS_RATE_LIMITS.sync_x,
      },
    },
  ),
  github: defineBackgroundJob<{ githubAccountId: string; resume?: FriendSyncResume }>(
    FIND_YOUR_FRIENDS_DOMAIN,
    {
      ...defaults,
      name: 'syncGithubFriends',
      priority: PRIORITY_TASK,
      ordering: {
        key: 'find-your-friends:sync_github',
        rateLimit: FIND_YOUR_FRIENDS_RATE_LIMITS.sync_github,
      },
    },
  ),
}
export const FIND_YOUR_FRIENDS_JOBS = [
  ...Object.values(FRIEND_DISPATCH_JOBS),
  ...Object.values(FRIEND_SYNC_JOBS),
]
