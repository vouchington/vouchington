import { PRIORITY_TASK } from '../config.mts'
import { defineBackgroundDomain, defineBackgroundJob } from './define-job.mts'

// Domain ordering bounds DB-only work globally; workerConcurrency sizes one process.
export const MODERATION_SIGNALS_DOMAIN = defineBackgroundDomain({
  domain: 'moderation-signals',
  workerConcurrency: 10,
})

export type SpamDetectionData = { versionId: string }
export type BanHistoryMatch = {
  banId: string
  sourceUserId: string
  sourcePostId: string
  candidatePostId: string
}

export type BanEmbeddingHistoryCursor = {
  asOf: string
  afterPresenceId?: string
  hasCandidate?: boolean
  afterBanId: string
  banId?: string
  afterSourceId?: string
  sourceId?: string
  afterCandidateId?: string
  best?: BanHistoryMatch & { score: number }
  hashMatch?: BanHistoryMatch
}

export type BanEvasionData = {
  communityId: string
  userId: string
  postId?: string
  history?: { rootJobId: string; page: number; cursor: BanEmbeddingHistoryCursor }
}

const RETENTION = { removeOnComplete: 100, removeOnFail: 100 } as const

/** GlideMQ retries a thrown provider error. The attempt row is not a lease or a retry budget. */
export const MODERATION_SIGNALS_SPAM_DETECTION_JOB = defineBackgroundJob<SpamDetectionData>(
  MODERATION_SIGNALS_DOMAIN,
  {
    name: 'spam_detection',
    priority: PRIORITY_TASK,
    attempts: 3,
    backoff: { type: 'exponential', delay: 60_000, jitter: 0.2 },
    ...RETENTION,
  },
)

export const MODERATION_SIGNALS_BAN_EVASION_JOB = defineBackgroundJob<BanEvasionData>(
  MODERATION_SIGNALS_DOMAIN,
  {
    name: 'ban_evasion',
    priority: PRIORITY_TASK,
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000, jitter: 0.5 },
    ...RETENTION,
  },
)

export const MODERATION_SIGNALS_JOBS = [
  MODERATION_SIGNALS_SPAM_DETECTION_JOB,
  MODERATION_SIGNALS_BAN_EVASION_JOB,
] as const
