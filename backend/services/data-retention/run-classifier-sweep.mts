import { sweepClassifierChildPage, type ChildSweep } from './cleanup-classifier-children.mts'
import {
  sweepClassifierDefaultChildPage,
  type ClassifierDefaultChildSweep,
} from './cleanup-classifier-default-children.mts'
import { sweepVersionPage } from './cleanup-classifier-identity-versions.mts'
import { sweepClassifierPage, type Sweep } from './cleanup-classifier-pages.mts'
import type { OwnedTransaction } from '@data-stores/psql'
import { assertPositiveInteger } from './normalize-positive-integer.mts'

import type { PageResult } from './classifier-sweep-types.mts'

type SweepTarget =
  | { kind: 'children'; sweep: ChildSweep }
  | {
      kind: 'default'
      sweep: ClassifierDefaultChildSweep
      batchIds?: readonly string[] | undefined
    }
  | { kind: 'versions' }
  | {
      kind: 'records'
      sweep: Sweep
      deletePage: (query: OwnedTransaction, ids: readonly string[]) => Promise<number>
      recordIds?: readonly string[] | undefined
    }

/** Scan raw keys before eligibility checks so blocked rows cannot starve later pages. */
export async function runClassifierSweep(
  {
    batchSize,
    maxBatches,
    cutoffId,
    lowerBoundId,
  }: { batchSize: number; maxBatches: number; cutoffId: string; lowerBoundId: string },
  target: SweepTarget,
): Promise<PageResult> {
  assertPositiveInteger(batchSize, 'batchSize')
  assertPositiveInteger(maxBatches, 'maxBatches')
  let scanned = 0
  let deleted = 0
  let hasMore = false
  for (let batch = 0; batch < maxBatches; batch++) {
    // Blocked rows still advance the committed cursor. Only the page knows if more keys remain.
    /* oxlint-disable no-await-in-loop -- the next transaction reads the preceding checkpoint */
    // no-mistakes-disable-next-line query-reached-per-item: each capped raw-key page commits its cursor and deletions together before the next transaction reads that cursor
    const page = await commitSweepPage(target, cutoffId, lowerBoundId, batchSize)
    /* oxlint-enable no-await-in-loop */
    scanned += page.scanned
    deleted += page.deleted
    hasMore = page.hasMore
    if (!hasMore) break
  }
  return { scanned, deleted, hasMore }
}

function commitSweepPage(
  target: SweepTarget,
  cutoffId: string,
  lowerBoundId: string,
  batchSize: number,
): Promise<PageResult> {
  switch (target.kind) {
    case 'children':
      return sweepClassifierChildPage(target.sweep, cutoffId, lowerBoundId, batchSize)
    case 'default':
      return sweepClassifierDefaultChildPage(
        target.sweep,
        cutoffId,
        lowerBoundId,
        batchSize,
        target.batchIds,
      )
    case 'versions':
      return sweepVersionPage(cutoffId, lowerBoundId, batchSize)
    case 'records':
      return sweepClassifierPage(
        target.sweep,
        cutoffId,
        lowerBoundId,
        batchSize,
        target.deletePage,
        target.recordIds,
      )
  }
}
