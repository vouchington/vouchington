import { seedReceiptReviewRetirementCapacity } from './copyright-receipt-review-retirement-seed.mts'
import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { write } from '@data-stores/psql'
import { sweepCopyrightReceiptReviews } from '@services/copyright-notices/retention-receipt-reviews'
import { DEFAULT_DATA_RETENTION_CONFIG } from '@services/data-retention/config'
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

const pageSize = DEFAULT_DATA_RETENTION_CONFIG.batch_size
const oldReviewCount = pageSize * 2 + 1
// Keep the 500 scattered targets below 1% of the corpus in the post-VACUUM capture.
const receiptStride = 65
const recentReviewCount = (oldReviewCount - 1) * (receiptStride - 1)
const recentHistoryStride = 4
const reviewHistoryCount = oldReviewCount + Math.ceil(recentReviewCount / recentHistoryStride)
const recentHoldCount = pageSize * 8
const seedEpoch = Date.UTC(2000, 0, 1)
const candidateBefore = new Date('2001-01-01T00:00:00Z')
const pageQuery = 'pageCopyrightReceiptReviewRetirement'
const deleteQuery = 'deleteExpiredCopyrightReceiptPreservationHolds'
const deleteReviewQuery = 'deleteExpiredStandaloneCopyrightEmailReviews'
const eraseReviewedQuery = 'deleteRetiredCopyrightReviewedRecommendations'
const retireQuery = 'retireCopyrightReceiptReviewPage'
const authorizeQuery = 'enableCopyrightReceiptReviewRetirement'
const eligibilityFunction = 'fn_copyright_receipt_review_retirement_eligible'
const queryNames = [pageQuery, deleteQuery, deleteReviewQuery, eraseReviewedQuery, retireQuery]

function sweepOnePage() {
  return sweepCopyrightReceiptReviews({ batchSize: pageSize, maxBatches: 1, now: candidateBefore })
}

async function capturePage(
  scenario: string,
  page: readonly Candidate[],
  observed: readonly Candidate[],
  previouslyScanned: readonly Candidate[],
) {
  const expiredHoldsPerPage = countExpiredHolds(page)
  const retired = page.filter(candidate => candidate.holdState === 0 || candidate.holdState === 3)
  const guardedRows = page.length + retired.length
  const maxEligibilityCalls = [0, 2 * expiredHoldsPerPage, guardedRows, guardedRows, 2 * pageSize]
  const scanned = [...previouslyScanned, ...page]
  // The continuation can bitmap-scan and sort the remaining due receipts before LIMIT.
  const isContinuation = previouslyScanned.length > 0
  const remainingDue = oldReviewCount - previouslyScanned.length
  const maxSortInputs = [isContinuation ? remainingDue : 0, 0, retired.length, 0, 0]
  const allRetired = scanned.filter(
    candidate => candidate.holdState === 0 || candidate.holdState === 3,
  )
  registerScenarioContract(scenario, {
    allowEmptyResult: true, // DELETE without RETURNING.
    seededRows: {
      copyright_notice_email_intakes: oldReviewCount + recentReviewCount,
      [receiptReviewHistoryRelation]: reviewHistoryCount,
      [reviewedRecommendationRelation]: oldReviewCount + recentReviewCount,
      copyright_email_receipt_preservation_holds:
        observed.filter(candidate => candidate.holdId !== null).length + recentHoldCount,
    },
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT', queryContains: pageQuery },
      { kind: 'queryBinds', token: 'ANY', queryContains: deleteQuery },
      { kind: 'queryBinds', token: 'ANY', queryContains: retireQuery },
      { kind: 'queryBinds', token: 'LIMIT', queryContains: deleteReviewQuery },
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
        queryContains: retireQuery,
        noSort: true,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_email_intakes',
        captureIndex: 0,
        max: isContinuation ? remainingDue : pageSize,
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
        queryContains: deleteQuery,
        noSort: true,
      },
      // The gate counts the indexed target read and the UPDATE output.
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_email_intakes',
        captureIndex: 4,
        max: 2 * pageSize,
      },
      {
        kind: 'maxProcessedRows',
        relation: reviewedRecommendationRelation,
        captureIndex: 3,
        max: 500, // Each capture passes 250 eligible copies and filters out 250 ineligible copies.
      },
      // The review and recommendation writes check each candidate and recheck eligible rows in their triggers.
      ...maxEligibilityCalls.map((max, captureIndex) => ({
        kind: 'maxFunctionCalls' as const,
        function: eligibilityFunction,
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
        pageSize,
        candidateBefore,
        observed,
        retired: allRetired,
        scanned,
        retiredOnPage: retired.length,
      }),
    undefined,
    queryNames,
    {
      localSettings: { 'app.copyright_receipt_review_retirement': 'on' },
      exactCapturedNames: [pageQuery, authorizeQuery, ...queryNames.slice(1)],
      useWallClock: true,
    },
  )
}

export async function runCopyrightReceiptReviewRetirementCapacity(): Promise<void> {
  const timestamp = seedEpoch + randomInt(86_400_000)
  const candidates = makeOldCandidates(timestamp, oldReviewCount, receiptStride)
  const oldIds = candidates.map(candidate => candidate.id)
  const recentIds = makeRecentIds(timestamp, oldReviewCount, receiptStride)
  assert.equal(recentIds.length, recentReviewCount)
  const firstPage = candidates.filter(candidate => candidate.pageIndex === 0)
  const continuation = candidates.filter(candidate => candidate.pageIndex === 1)
  assert.equal(firstPage.length, pageSize)
  assert.equal(continuation.length, pageSize)
  try {
    await seedReceiptReviewRetirementCapacity(candidates, recentIds, {
      candidateBefore,
      recentHistoryStride,
      recentHoldCount,
    })
    await capturePage('copyright-receipt-review-retirement-first-page', firstPage, candidates, [])
    // Move the first page out of the due window through the real sweep before capturing the next.
    assert.deepEqual(await sweepOnePage(), {
      scanned: pageSize,
      retired: pageSize / 2,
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
