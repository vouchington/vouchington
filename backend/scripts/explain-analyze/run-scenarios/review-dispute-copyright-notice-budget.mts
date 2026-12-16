import assert from 'node:assert/strict'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import {
  deleteCoveredReviewDisputeChanges,
  listReviewDisputeCopyrightNotices,
} from '@services/data-retention/cleanup-review-dispute-notices'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { withRolledBackCapture } from './rollback-capture.mts'
import {
  seedDisputeCopyrightCoverage,
  seedResolvedTargetAssessments,
  DISPUTE_EXPIRY,
  DISPUTE_SWEEP_TIME,
} from './review-dispute-copyright-notice-fixture.mts'

const TARGET_RELATION = 'copyright_notice_targets'
const ASSESSMENT_LINKS = 'copyright_notice_legal_hold_assessment_targets'
const LARGE_COHORT = 1_000
const expiryId = getMinUuidv7ForDate(DISPUTE_EXPIRY)
const PLACEMENT_SCENARIO = 'review-dispute-copyright-placement-budget'
const ASSESSMENT_SCENARIO = 'review-dispute-copyright-assessment-budget'
const SHARED_ASSESSMENT_SCENARIO = 'review-dispute-copyright-shared-assessment-budget'

export async function captureDisputeCopyrightNoticeBudget(topicId: string): Promise<void> {
  await captureTargetBudget(topicId, 'review-dispute-copyright-notice-budget', 1, LARGE_COHORT)
  await captureTargetBudget(topicId, 'review-dispute-copyright-many-notices', 100, 10)
  await capturePlacementBudget(topicId)
  await captureAssessmentBudget(topicId)
  await captureSharedAssessmentBudget(topicId)
}

async function captureTargetBudget(
  topicId: string,
  scenario: string,
  notices: number,
  revisions: number,
): Promise<void> {
  await using query = await beginTransaction()
  const { ids } = await seedDisputeCopyrightCoverage(query, topicId, {
    placements: 1,
    targets: revisions,
    notices,
    history: 1,
  })
  const budget = 1
  await query('/* analyzeDisputeNoticeBudgetTargets */ ANALYZE copyright_notice_targets')
  registerScenarioContract(scenario, {
    seededRows: { [TARGET_RELATION]: notices * revisions },
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_copyright_notice_targets__post'] },
      { kind: 'maxProcessedRows', relation: TARGET_RELATION, max: budget + 1 },
    ],
  })
  await captureCoverage(query, scenario, async () => {
    const rows = await readCoverage(query, ids, budget)
    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.overflow, notices > budget)
    assert.equal(rows[0]?.used_full_budget, true)
    assert.equal(new Set(rows[0]?.notice_ids).size, Math.min(notices, budget + 1))
  })
}

async function capturePlacementBudget(topicId: string): Promise<void> {
  await using query = await beginTransaction()
  const { ids } = await seedDisputeCopyrightCoverage(query, topicId, {
    placements: LARGE_COHORT,
    targets: 0,
    history: 3,
  })
  const budget = 3
  registerScenarioContract(PLACEMENT_SCENARIO, {
    expectations: [{ kind: 'maxProcessedRows', relation: TARGET_RELATION, max: 0 }],
  })
  await captureCoverage(query, PLACEMENT_SCENARIO, async () => {
    const rows = await readCoverage(query, ids, budget)
    assert.deepEqual(
      rows.map(row => [row.change_id, row.overflow, row.used_full_budget, row.notice_ids]),
      [
        [ids[0], false, true, []],
        [ids[1], false, true, []],
        [ids[2], false, true, []],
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
    seededRows: { [ASSESSMENT_LINKS]: LARGE_COHORT },
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_copyright_notice_legal_hold_assessment_targets__post'],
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
      const result = await deleteCoveredReviewDisputeChanges(
        query,
        ids,
        expiryId,
        DISPUTE_SWEEP_TIME,
        budget,
        [target.copyright_notice_id],
      )
      assert.deepEqual(result, {
        changed: 0,
        overflow_change_id: ids[0],
        overflow_used_full_budget: true,
      })
    },
    undefined,
    'deleteExpiredReviewDisputeChanges',
    { transaction: query },
  )
}

async function captureSharedAssessmentBudget(topicId: string): Promise<void> {
  await using query = await beginTransaction()
  const { ids, targets } = await seedDisputeCopyrightCoverage(query, topicId, {
    placements: 1,
    targets: 2,
    history: 1,
  })
  const target = targets[0]
  assert(target)
  await seedResolvedTargetAssessments(query, target, 2)
  await query(
    "/* enableDisputeAssessmentBudgetDelete */ SELECT set_config('app.history_retention_cleanup', 'on', true)",
  )
  registerScenarioContract(SHARED_ASSESSMENT_SCENARIO, {
    expectations: [{ kind: 'maxProcessedRows', relation: ASSESSMENT_LINKS, max: 4 }],
  })
  await runAndCapture(
    SHARED_ASSESSMENT_SCENARIO,
    () =>
      withRolledBackCapture(query, async () => {
        const result = await deleteCoveredReviewDisputeChanges(
          query,
          ids,
          expiryId,
          DISPUTE_SWEEP_TIME,
          3,
          [target.copyright_notice_id],
        )
        assert.deepEqual(result, {
          changed: 1,
          overflow_change_id: null,
          overflow_used_full_budget: null,
        })
      }),
    undefined,
    'deleteExpiredReviewDisputeChanges',
    { transaction: query },
  )
}

function readCoverage(query: TransactionQuery, ids: string[], budget: number) {
  return listReviewDisputeCopyrightNotices(query, ids, expiryId, DISPUTE_SWEEP_TIME, budget)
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
