import assert from 'node:assert/strict'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import {
  deleteCoveredReviewDisputeChanges,
  listReviewDisputeCopyrightNotices,
} from '@services/data-retention/cleanup-review-dispute-notices'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  seedDisputeCopyrightCoverage,
  seedResolvedTargetAssessments,
  DISPUTE_EXPIRY,
  DISPUTE_SWEEP_TIME,
} from './review-dispute-copyright-notice-fixture.mts'

const TARGET_RELATION = 'copyright_notice_targets'
const ASSESSMENT_LINKS = 'copyright_notice_legal_hold_assessment_targets'
const LARGE_COHORT = 1_000
const TARGET_SCENARIO = 'review-dispute-copyright-notice-budget'
const PLACEMENT_SCENARIO = 'review-dispute-copyright-placement-budget'
const ASSESSMENT_SCENARIO = 'review-dispute-copyright-assessment-budget'

export async function captureDisputeCopyrightNoticeBudget(topicId: string): Promise<void> {
  await captureTargetBudget(topicId)
  await capturePlacementBudget(topicId)
  await captureAssessmentBudget(topicId)
}

async function captureTargetBudget(topicId: string): Promise<void> {
  await using query = await beginTransaction()
  const { ids } = await seedDisputeCopyrightCoverage(query, topicId, {
    placements: 1,
    targets: LARGE_COHORT,
    history: 1,
  })
  const budget = 1
  await query('/* analyzeDisputeNoticeBudgetTargets */ ANALYZE copyright_notice_targets')
  registerScenarioContract(TARGET_SCENARIO, {
    seededRows: { [TARGET_RELATION]: LARGE_COHORT },
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_copyright_notice_targets__placement'] },
      { kind: 'maxProcessedRows', relation: TARGET_RELATION, max: budget + 1 },
    ],
  })
  await captureCoverage(query, TARGET_SCENARIO, async () => {
    const rows = await readCoverage(query, ids, budget)
    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.overflow, true)
    assert.equal(rows[0]?.notice_ids.length, budget + 1)
  })
}

async function capturePlacementBudget(topicId: string): Promise<void> {
  await using query = await beginTransaction()
  const { ids } = await seedDisputeCopyrightCoverage(query, topicId, {
    placements: 2,
    targets: 0,
    history: 3,
  })
  const budget = 3
  registerScenarioContract(PLACEMENT_SCENARIO, {
    expectations: [{ kind: 'maxProcessedRows', relation: 'image_placements', max: budget + 1 }],
  })
  await captureCoverage(query, PLACEMENT_SCENARIO, async () => {
    const rows = await readCoverage(query, ids, budget)
    assert.deepEqual(
      rows.map(row => [row.change_id, row.overflow, row.used_full_budget, row.notice_ids]),
      [
        [ids[0], false, true, []],
        [ids[1], true, false, []],
      ],
    )
  })
}

async function captureAssessmentBudget(topicId: string): Promise<void> {
  await using query = await beginTransaction()
  const { ids, targets } = await seedDisputeCopyrightCoverage(query, topicId, {
    placements: 1,
    targets: 1,
    history: 1,
  })
  const target = targets[0]
  assert(target)
  await seedResolvedTargetAssessments(query, target, LARGE_COHORT)
  await query(
    '/* analyzeDisputeNoticeAssessments */ ANALYZE copyright_notice_legal_hold_assessment_targets',
  )
  const budget = 1
  registerScenarioContract(ASSESSMENT_SCENARIO, {
    allowEmptyResult: true,
    seededRows: { [ASSESSMENT_LINKS]: LARGE_COHORT },
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_copyright_notice_legal_hold_assessment_targets__target'],
      },
      { kind: 'maxProcessedRows', relation: ASSESSMENT_LINKS, max: budget + 1 },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_legal_hold_assessments',
        max: budget,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_legal_hold_resolutions',
        max: budget,
      },
    ],
  })
  await runAndCapture(
    ASSESSMENT_SCENARIO,
    async () => {
      const changed = await deleteCoveredReviewDisputeChanges(
        query,
        ids,
        getMinUuidv7ForDate(DISPUTE_EXPIRY),
        DISPUTE_SWEEP_TIME,
        budget,
        [target.copyright_notice_id],
      )
      assert.equal(changed, 0)
    },
    undefined,
    'deleteExpiredReviewDisputeChanges',
    { transaction: query },
  )
}

function readCoverage(query: TransactionQuery, ids: string[], budget: number) {
  return listReviewDisputeCopyrightNotices(
    query,
    ids,
    getMinUuidv7ForDate(DISPUTE_EXPIRY),
    DISPUTE_SWEEP_TIME,
    budget,
  )
}

async function captureCoverage(
  query: TransactionQuery,
  scenario: string,
  check: () => Promise<void>,
): Promise<void> {
  await runAndCapture(scenario, check, undefined, 'listReviewDisputeCopyrightNotices', {
    transaction: query,
  })
}
