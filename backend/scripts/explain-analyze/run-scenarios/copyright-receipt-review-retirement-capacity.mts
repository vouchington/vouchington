import {
  receiptQueries as q,
  receiptQueryNames as queryNames,
  receiptSpec as s,
  seedReceiptReviewRetirementCapacity,
  sweepOnePage,
} from './copyright-receipt-review-retirement-seed.mts'
import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { write } from '@data-stores/psql'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  countExpiredHolds,
  deferDueReviews,
  makeOldCandidates,
  makeRecentIds,
  receiptReviewHistoryRelation,
  reviewedRecommendationRelation,
  verifyReceiptRetirementPage,
  type Candidate,
} from './copyright-receipt-review-retirement-fixture.mts'

async function capturePage(
  scenario: string,
  page: readonly Candidate[],
  observed: readonly Candidate[],
  previouslyScanned: readonly Candidate[],
) {
  const expiredHoldsPerPage = countExpiredHolds(page)
  const retired = page.filter(candidate => candidate.holdState === 0 || candidate.holdState === 3)
  const guardedRows = page.length + retired.length
  const maxEligibilityCalls = [0, 2 * expiredHoldsPerPage, guardedRows, guardedRows, 2 * s.pageSize]
  const scanned = [...previouslyScanned, ...page]
  // The continuation can bitmap-scan and sort the remaining due receipts before LIMIT.
  const isContinuation = previouslyScanned.length > 0
  const remainingDue = s.oldReviewCount - previouslyScanned.length
  const maxSortInputs = [isContinuation ? remainingDue : 0, 0, retired.length, 0, 0]
  const allRetired = scanned.filter(
    candidate => candidate.holdState === 0 || candidate.holdState === 3,
  )
  registerScenarioContract(scenario, {
    allowEmptyResult: true, // DELETE without RETURNING.
    seededRows: {
      copyright_notice_email_intakes: s.oldReviewCount + s.recentReviewCount,
      [receiptReviewHistoryRelation]: s.reviewHistoryCount,
      [reviewedRecommendationRelation]: s.oldReviewCount + s.recentReviewCount,
      copyright_email_receipt_preservation_holds:
        observed.filter(candidate => candidate.holdId !== null).length + s.recentHoldCount,
    },
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT', queryContains: q.page },
      { kind: 'queryBinds', token: 'ANY', queryContains: q.deleteHold },
      { kind: 'queryBinds', token: 'ANY', queryContains: q.retire },
      { kind: 'queryBinds', token: 'LIMIT', queryContains: q.deleteReview },
      {
        kind: 'maxProcessedRows',
        relation: receiptReviewHistoryRelation,
        captureIndex: 2,
        max: guardedRows,
      },
      {
        kind: 'usesIndexes',
        indexes: [
          'copyright_notice_email_intakes_pkey',
          'idx_copyright_notice_email_intakes__received_id',
        ],
        anyOf: true,
        queryContains: q.retire,
        noSort: true,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_email_intakes',
        captureIndex: 0,
        max: isContinuation ? remainingDue : s.pageSize,
      },
      // A 500-receipt page has 125 expired holds, so the candidate scan and primary-key
      // DELETE lookup each visit 125 rows, for 250 total.
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_email_receipt_preservation_holds',
        captureIndex: 1,
        max: 2 * expiredHoldsPerPage,
      },
      {
        kind: 'usesIndexes',
        indexes: [
          'idx_cpyrght_eml_rcpt_prsrvtn_hlds__receipt_release',
          'copyright_email_receipt_preservation_holds_pkey',
        ],
        queryContains: q.deleteHold,
        noSort: true,
      },
      // The gate counts the indexed target read and the UPDATE output.
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_email_intakes',
        captureIndex: 4,
        max: 2 * s.pageSize,
      },
      {
        kind: 'maxProcessedRows',
        relation: reviewedRecommendationRelation,
        captureIndex: 3,
        max: 500, // The indexed lookup and UPDATE each visit 250 eligible copies.
      },
      {
        kind: 'boundedIndexRead',
        relation: reviewedRecommendationRelation,
        index: 'uq_cpyrght_ntc_eml_intk_rcmmndtn_idntts__retained_receipt',
        keys: ['copyright_notice_email_intake_id'],
        lookupQueries: [q.eraseReviewed],
        captureIndex: 3,
        unnestPagedWrite: { operation: 'Update' },
      },
      // The review and recommendation writes check each candidate and recheck eligible rows in their triggers.
      ...maxEligibilityCalls.map((max, captureIndex) => ({
        kind: 'maxFunctionCalls' as const,
        function: q.eligibility,
        captureIndex,
        max,
      })),
      ...maxSortInputs.map((max, captureIndex) => ({
        kind: 'maxInputRows' as const,
        nodeType: 'Sort' as const,
        captureIndex,
        max,
      })),
    ],
  })
  await runAndCapture(
    scenario,
    () =>
      verifyReceiptRetirementPage({
        pageSize: s.pageSize,
        candidateBefore: s.candidateBefore,
        observed,
        retired: allRetired,
        scanned,
        retiredOnPage: retired.length,
      }),
    undefined,
    queryNames,
    {
      localSettings: { 'app.copyright_receipt_review_retirement': 'on' },
      exactCapturedNames: [q.page, q.authorize, ...queryNames.slice(1)],
      useWallClock: true,
    },
  )
}

export async function runCopyrightReceiptReviewRetirementCapacity(): Promise<void> {
  const timestamp = s.seedEpoch + randomInt(86_400_000)
  const candidates = makeOldCandidates(timestamp, s.oldReviewCount, s.receiptStride)
  const oldIds = candidates.map(candidate => candidate.id)
  const recentIds = makeRecentIds(timestamp, s.oldReviewCount, s.receiptStride)
  assert.equal(recentIds.length, s.recentReviewCount)
  const firstPage = candidates.filter(candidate => candidate.pageIndex === 0)
  const continuation = candidates.filter(candidate => candidate.pageIndex === 1)
  assert.equal(firstPage.length, s.pageSize)
  assert.equal(continuation.length, s.pageSize)
  try {
    await seedReceiptReviewRetirementCapacity(candidates, recentIds, s)
    await capturePage('copyright-receipt-review-retirement-first-page', firstPage, candidates, [])
    // Move the first page out of the due window through the real sweep before capturing the next.
    assert.deepEqual(await sweepOnePage(), {
      scanned: s.pageSize,
      retired: s.pageSize / 2,
      hasMore: true,
    })
    // Exercise the post-autovacuum visibility-map and stats state directly (#6778).
    await write(
      '/* vacuumAnalyzeCopyrightReceiptReviewContinuation */ VACUUM (ANALYZE) copyright_notice_email_intakes',
    )
    await capturePage(
      'copyright-receipt-review-retirement-continuation',
      continuation,
      candidates,
      firstPage,
    )
  } finally {
    await deferDueReviews(oldIds)
  }
}
