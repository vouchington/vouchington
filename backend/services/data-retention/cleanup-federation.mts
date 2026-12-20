import { beginTransaction } from '@data-stores/psql'
import { cleanupSweepWithQuery } from './cleanup-federation-run.mts'
import {
  cleanupActivityPubReplayLedger,
  type ReplayCleanupPage,
} from './cleanup-activitypub-replay.mts'
import type { FederationRetentionPage } from './cleanup-federation.types.mts'

import { cleanupActivityPubTerminalIdentities } from './cleanup-activitypub-tombstones.mts'

export type { FederationRetentionPage } from './cleanup-federation.types.mts'
export type FederationRetentionResult = {
  followerDistributions: FederationRetentionPage
  inboxReplay: ReplayCleanupPage
  terminalFollowIdentities: { deleted: number; hasMore: boolean }
  terminalLikeIdentities: { deleted: number; hasMore: boolean }
}

/** Sweep terminal follower deliveries and the inbound replay ledger under its age gate. */
export async function cleanupFederationRetention(options: {
  batchSize: number
  maxBatches: number
  replayOnly?: boolean
  now?: Date
}): Promise<FederationRetentionResult> {
  assertPositiveInteger(options.batchSize, 'batchSize')
  assertPositiveInteger(options.maxBatches, 'maxBatches')
  const replayOptions = {
    batchSize: options.batchSize,
    maxBatches: options.maxBatches,
    ...(options.now ? { now: options.now } : {}),
  }
  const [page, inboxReplay, terminalFollowIdentities, terminalLikeIdentities] = await Promise.all([
    options.replayOnly
      ? { deleted: 0, hasMore: false, continuationPosition: null }
      : cleanupFollowerDistributionPage(options),
    cleanupActivityPubReplayLedger(replayOptions),
    options.replayOnly
      ? { deleted: 0, hasMore: false }
      : cleanupActivityPubTerminalIdentities('follow', replayOptions),
    options.replayOnly
      ? { deleted: 0, hasMore: false }
      : cleanupActivityPubTerminalIdentities('like', replayOptions),
  ])
  return {
    followerDistributions: page,
    inboxReplay,
    terminalFollowIdentities,
    terminalLikeIdentities,
  }
}

export async function cleanupFollowerDistributionPage(options: {
  batchSize: number
  now?: Date
}): Promise<FederationRetentionPage> {
  await using query = await beginTransaction()
  const page = await cleanupSweepWithQuery(options, query)
  await query.commit()
  return page
}

function assertPositiveInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive safe integer`)
  }
}
