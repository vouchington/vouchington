import {
  sweepClassifierChildPageWithQuery,
  type ChildSweep,
} from './cleanup-classifier-children.mts'
import {
  sweepClassifierDefaultChildPageWithQuery,
  type ClassifierDefaultChildSweep,
} from './cleanup-classifier-default-children.mts'
import { sweepClassifierVersionedIdentityPageWithQuery } from './cleanup-classifier-identity-versions.mts'
import { sweepClassifierPage, type Sweep } from './cleanup-classifier-pages.mts'
import { beginTransaction, type OwnedTransaction } from '@data-stores/psql'
import { assertPositiveInteger } from './normalize-positive-integer.mts'

export type PageResult = { scanned: number; deleted: number; hasMore: boolean }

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

async function commitSweepPage(
  target: SweepTarget,
  cutoffId: string,
  lowerBoundId: string,
  batchSize: number,
): Promise<PageResult> {
  await using query = await beginTransaction()
  let page: PageResult
  switch (target.kind) {
    case 'children':
      page = await sweepClassifierChildPageWithQuery(
        query,
        target.sweep,
        cutoffId,
        lowerBoundId,
        batchSize,
      )
      break
    case 'default':
      page = await sweepClassifierDefaultChildPageWithQuery(
        query,
        target.sweep,
        cutoffId,
        lowerBoundId,
        batchSize,
        target.batchIds,
      )
      break
    case 'versions':
      page = await sweepClassifierVersionedIdentityPageWithQuery(
        query,
        cutoffId,
        lowerBoundId,
        batchSize,
      )
      break
    case 'records':
      page = await sweepClassifierPage(
        query,
        target.sweep,
        cutoffId,
        lowerBoundId,
        batchSize,
        target.deletePage,
        target.recordIds,
      )
      break
  }
  await query.commit()
  return page
}
