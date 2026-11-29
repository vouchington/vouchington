import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { psql, write } from '@data-stores/psql'
import { runWithCapturedQueries } from '@data-stores/psql/query-capture'
import { sweepCopyrightReceiptReviews } from '@services/copyright-notices/retention-receipt-reviews'
import { DEFAULT_DATA_RETENTION_CONFIG } from '@services/data-retention/config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  countExpiredHolds,
  deferDueReviews,
  inspectOutcome,
  makeOldCandidates,
  makeRecentIds,
  reviewedRecommendationRelation,
  seedHolds,
  seedReviews,
  seedReviewedRecommendations,
  type Candidate,
} from './copyright-receipt-review-retirement-fixture.mts'

const pageSize = DEFAULT_DATA_RETENTION_CONFIG.batch_size
const oldReviewCount = pageSize * 2 + 1
// Keep the 500 scattered targets below 1% of the corpus in the post-VACUUM capture.
const receiptStride = 65
const recentReviewCount = (oldReviewCount - 1) * (receiptStride - 1)
const recentHoldCount = pageSize * 8
const seedEpoch = Date.UTC(2000, 0, 1)
const candidateBefore = new Date('2001-01-01T00:00:00Z')
const pageQuery = 'pageCopyrightReceiptReviewRetirement'
const deleteQuery = 'deleteExpiredCopyrightReceiptPreservationHolds'
const eraseReviewedQuery = 'deleteRetiredCopyrightReviewedRecommendations'
const retireQuery = 'retireCopyrightReceiptReviewPage'
const authorizeQuery = 'enableCopyrightReceiptReviewRetirement'
const eligibilityFunction = 'fn_copyright_receipt_review_retirement_eligible'
const queryNames = [pageQuery, deleteQuery, eraseReviewedQuery, retireQuery]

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
  const scanned = [...previouslyScanned, ...page]
  // The continuation can bitmap-scan and sort the remaining due receipts before LIMIT.
  const isContinuation = previouslyScanned.length > 0
  const remainingDue = oldReviewCount - previouslyScanned.length
  const allRetired = scanned.filter(
    candidate => candidate.holdState === 0 || candidate.holdState === 3,
  )
  registerScenarioContract(scenario, {
    allowEmptyResult: true, // DELETE without RETURNING.
    seededRows: {
      copyright_notice_email_intake_receipts: oldReviewCount + recentReviewCount,
      [reviewedRecommendationRelation]: oldReviewCount + recentReviewCount,
      copyright_email_receipt_preservation_holds:
        observed.filter(candidate => candidate.holdId !== null).length + recentHoldCount,
    },
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT', queryContains: pageQuery },
      { kind: 'queryBinds', token: 'ANY', queryContains: deleteQuery },
      { kind: 'queryBinds', token: 'ANY', queryContains: retireQuery },
      {
        kind: 'usesIndexes',
        indexes: ['copyright_notice_email_intake_receipts_pkey'],
        queryContains: retireQuery,
        noSort: true,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_email_intake_receipts',
        captureIndex: 0,
        max: isContinuation ? remainingDue : pageSize,
      },
      // The gate counts the indexed expired-hold candidate scan and primary-key DELETE lookup
      // (expiredHoldsPerPage each = 250 for the 500-row page).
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
        relation: 'copyright_notice_email_intake_receipts',
        captureIndex: 3,
        max: 2 * pageSize,
      },
      {
        kind: 'maxProcessedRows',
        relation: reviewedRecommendationRelation,
        captureIndex: 2,
        max: 500, // Each capture passes 250 eligible copies and filters out 250 ineligible copies.
      },
      { kind: 'maxFunctionCalls', function: eligibilityFunction, captureIndex: 0, max: 0 },
      // One predicate and one BEFORE DELETE trigger call per expired hold.
      {
        kind: 'maxFunctionCalls',
        function: eligibilityFunction,
        captureIndex: 1,
        max: 2 * expiredHoldsPerPage,
      },
      {
        kind: 'maxFunctionCalls',
        function: eligibilityFunction,
        captureIndex: 2,
        max: 2 * pageSize,
      },
      {
        kind: 'maxFunctionCalls',
        function: eligibilityFunction,
        captureIndex: 3,
        max: 2 * pageSize,
      },
      {
        kind: 'maxInputRows',
        nodeType: 'Sort',
        captureIndex: 0,
        max: isContinuation ? remainingDue : 0,
      },
      { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 1, max: 0 },
      { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 2, max: 0 },
      { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 3, max: 0 },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      // The sweep owns its transaction, and the database will not let us restore cleared review
      // facts. Run every real statement, assert its effects on that connection, then roll back at
      // the adapter's commit boundary so both EXPLAIN modes can replay the original bindings.
      const begin = psql.beginBoundedTransaction
      psql.beginBoundedTransaction = async options => {
        const transaction = await begin(options)
        transaction.commit = async () => {
          await runWithCapturedQueries(() =>
            inspectOutcome(transaction, observed, allRetired, scanned),
          )
          await transaction.rollback()
        }
        return transaction
      }
      try {
        assert.deepEqual(await sweepOnePage(), {
          scanned: pageSize,
          retired: retired.length,
          hasMore: true,
        })
      } finally {
        psql.beginBoundedTransaction = begin
      }
    },
    undefined,
    queryNames,
    {
      localSettings: { 'app.copyright_receipt_review_retirement': 'on' },
      exactCapturedNames: [pageQuery, authorizeQuery, deleteQuery, eraseReviewedQuery, retireQuery],
      useWallClock: true,
    },
  )
}

export async function runCopyrightReceiptReviewRetirementCapacity(): Promise<void> {
  const timestamp = seedEpoch + randomInt(86_400_000)
  const recentTimestamp = Date.now()
  const candidates = makeOldCandidates(timestamp, oldReviewCount, receiptStride)
  const oldIds = candidates.map(candidate => candidate.id)
  const recentIds = makeRecentIds(timestamp, oldReviewCount, receiptStride)
  assert.equal(recentIds.length, recentReviewCount)
  const recentWithHolds = recentIds.slice(0, recentHoldCount)
  const firstPage = candidates.filter(candidate => candidate.pageIndex === 0)
  const continuation = candidates.filter(candidate => candidate.pageIndex === 1)
  assert.equal(firstPage.length, pageSize)
  assert.equal(continuation.length, pageSize)
  assert.equal(
    (await seedReviews(candidates, recentIds)).rowCount,
    oldIds.length + recentIds.length,
  )
  try {
    assert.equal(
      (await seedReviewedRecommendations([...oldIds, ...recentIds])).rowCount,
      oldIds.length + recentIds.length,
    )
    assert.equal(
      (await seedHolds(candidates, recentWithHolds, recentTimestamp, candidateBefore)).rowCount,
      candidates.filter(candidate => candidate.holdId !== null).length + recentHoldCount,
    )
    await write(
      `/* analyzeCopyrightReceiptReviewCapacity */ ANALYZE copyright_notice_email_intake_receipts, copyright_email_receipt_preservation_holds, ${reviewedRecommendationRelation}`,
    )
    await capturePage('copyright-receipt-review-retirement-first-page', firstPage, candidates, [])
    // Move the first page out of the due window through the real sweep before capturing the next.
    assert.deepEqual(await sweepOnePage(), {
      scanned: pageSize,
      retired: pageSize / 2,
      hasMore: true,
    })
    // Exercise the post-autovacuum visibility-map and stats state directly (#6778).
    await write(
      '/* vacuumAnalyzeCopyrightReceiptReviewContinuation */ VACUUM (ANALYZE) copyright_notice_email_intake_receipts',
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
