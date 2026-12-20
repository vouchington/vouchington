import { PRIORITY_DISPATCH, PRIORITY_TASK } from '../config.mts'
import { defineBackgroundDomain, defineBackgroundJob } from './define-job.mts'

export type UrlFlagCursor = {
  kind: 'url'
  urlId: string
  upperId?: string
  phase?: 'posts' | 'related' | 'rss' | 'aliases'
  afterId?: string
  parents?: { urlId: string; afterAliasId: string }[]
  afterAliasId?: string
}
export type RepairFlagCursor = {
  kind: 'repair'
  phase?: 'posts' | 'rss'
  afterId?: string
  upperId?: string
}
export type LookupReadmissionKey = { lookedUpAt: string; urlId: string }
export type LookupReadmissionWindow = { decisionInstant: number; cutoff: string }
export type LookupReadmissionCursor = {
  kind: 'readmission'
  after?: LookupReadmissionKey
  window?: LookupReadmissionWindow
  urlIds?: readonly string[]
}
export type HackerNewsFlagData = UrlFlagCursor | RepairFlagCursor | LookupReadmissionCursor

export const HACKER_NEWS_FLAGS_DOMAIN = defineBackgroundDomain({
  domain: 'hacker-news-flags',
  deferral: 'job',
  workerConcurrency: 3,
})
const defaults = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 1000 },
  removeOnComplete: true,
  removeOnFail: true,
} as const
export const FLAG_JOB = defineBackgroundJob<UrlFlagCursor>(HACKER_NEWS_FLAGS_DOMAIN, {
  ...defaults,
  name: 'refreshHackerNewsFlags',
  priority: PRIORITY_TASK,
  ordering: { key: 'hacker-news-flags:url' },
})
export const REPAIR_JOB = defineBackgroundJob<RepairFlagCursor>(HACKER_NEWS_FLAGS_DOMAIN, {
  ...defaults,
  name: 'repairHackerNewsFlags',
  priority: PRIORITY_DISPATCH,
  ordering: { key: 'hacker-news-flags:repair' },
})
export const READMISSION_JOB = defineBackgroundJob<LookupReadmissionCursor>(
  HACKER_NEWS_FLAGS_DOMAIN,
  {
    ...defaults,
    name: 'readmitHackerNewsLookups',
    priority: PRIORITY_DISPATCH,
    ordering: { key: 'hacker-news-flags:readmission' },
  },
)
export const HACKER_NEWS_FLAGS_JOBS = [FLAG_JOB, REPAIR_JOB, READMISSION_JOB] as const
