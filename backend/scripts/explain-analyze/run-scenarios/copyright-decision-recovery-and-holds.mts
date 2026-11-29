import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import { recoverMissingDecisionAssessments } from '@services/copyright-notices/enforcement-recovery'
import { activateLateCopyrightLegalHoldRestrictions } from '@services/copyright-notices/holds-late-restrictions'
import { getCopyrightSweepLimits } from '@services/copyright-notices/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedCopyrightDecisionRecovery } from '../seed-data/copyright-decision-recovery.mts'
import { seedCopyrightLateHoldRestrictions } from '../seed-data/copyright-late-hold-restrictions.mts'

const PAGE_SIZE = 100
const HOLDS_SCENARIO = 'copyright-late-hold-restrictions-at-cap'
const RECOVERY_FIRST_SCENARIO = 'copyright-decision-assessment-recovery-first'
const RECOVERY_CONTINUATION_SCENARIO = 'copyright-decision-assessment-recovery-continuation'
const RECOVERY_EMAIL_TAIL_SCENARIO = 'copyright-decision-assessment-recovery-email-tail'
const HOLDS_OP = 'activateLateCopyrightLegalHoldRestrictions'
const RECOVERY_OP = 'recoverMissingCopyrightDecisionAssessments'

// activateLateCopyrightLegalHoldRestrictions asserts legal edge enforcement once inserted returns rows.
const MEDIA_ENFORCEMENT_ENV = {
  MEDIA_DELIVERY_EDGE_ENFORCEMENT_MODE: 'enforce',
  MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED: 'true',
  MEDIA_DELIVERY_REGISTRY_TABLE: 'explain-only',
  MEDIA_DELIVERY_REGISTRY_REGION: 'us-east-1',
  MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID: 'explain-only',
}

async function captureRecoveryPage(options: {
  scenario: string
  tag: string
  seededRows: Record<string, number>
  expectedIds: string[]
  after?: string
  maxSubmissions: number
}): Promise<string> {
  const emailTail = options.scenario === RECOVERY_EMAIL_TAIL_SCENARIO
  const emailRows = emailTail ? 101 : 51
  // Summing EXPLAIN's per-loop averages can yield fractional work estimates.
  registerScenarioContract(options.scenario, {
    seededRows: options.seededRows,
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT' },
      ...(options.scenario === RECOVERY_CONTINUATION_SCENARIO
        ? [{ kind: 'usesIndexes' as const, indexes: ['copyright_notice_submissions_pkey'] }]
        : []),
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_submissions',
        max: options.maxSubmissions,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_form_intakes',
        max: emailTail ? 0 : 51.5,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_form_intake_reviews',
        max: emailTail ? 1 : 52,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_email_intake_notice_links',
        max: emailRows,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_email_intake_receipts',
        max: emailRows,
      },
      { kind: 'maxInputRows', nodeType: 'Sort', max: emailTail ? 0 : 51.5 },
      { kind: 'noSeqScan', relation: 'copyright_notice_form_intakes' },
      { kind: 'noSeqScan', relation: 'copyright_notice_form_intake_reviews' },
      { kind: 'noSeqScan', relation: 'copyright_notice_email_intake_notice_links' },
      { kind: 'noSeqScan', relation: 'copyright_notice_email_intake_receipts' },
    ],
  })
  let endCursor: string | null = null
  await runAndCapture(
    options.scenario,
    async () => {
      const page = await recoverMissingDecisionAssessments({
        limit: PAGE_SIZE,
        ...(options.after !== undefined ? { after: options.after } : {}),
      })
      assert.deepEqual(page, {
        results: options.expectedIds,
        page_info: {
          has_next_page: true,
          start_cursor: encodeCursor({ id: options.expectedIds[0]! }),
          end_cursor: encodeCursor({ id: options.expectedIds.at(-1)! }),
        },
      })
      endCursor = page.page_info.end_cursor
    },
    options.tag,
    RECOVERY_OP,
  )
  assert.ok(endCursor)
  return endCursor
}

export async function runCopyrightDecisionRecoveryAndHoldsScenarios(): Promise<void> {
  const { batchSize } = getCopyrightSweepLimits()
  assert.equal(batchSize, PAGE_SIZE)

  const holds = await seedCopyrightLateHoldRestrictions()
  const previousEnv = process.env
  try {
    process.env = { ...previousEnv, ...MEDIA_ENFORCEMENT_ENV }
    registerScenarioContract(HOLDS_SCENARIO, {
      seededRows: holds.seededRows,
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'maxProcessedRows', relation: 'copyright_restrictions', max: 1_450 },
        { kind: 'maxProcessedRows', relation: 'copyright_notice_targets', max: 50 },
        { kind: 'noSeqScan', relation: 'copyright_notice_targets' },
        {
          kind: 'usesIndexes',
          indexes: [
            'idx_copyright_restrictions__target',
            'idx_copyright_restrictions__one_active_per_target',
          ],
        },
      ],
    })
    await runAndCapture(
      HOLDS_SCENARIO,
      async () => {
        await using tx = await beginTransaction()
        const intentIds = await activateLateCopyrightLegalHoldRestrictions(
          holds.assessmentId,
          holds.chunkTargetIds,
          holds.receivedAt,
          tx,
        )
        assert.deepEqual(intentIds, [])
        const { rows: stateRows } = await tx<{ active_count: number; bound_count: number }>(
          `/* verifyLateHoldState */
          SELECT
            COUNT(*)::int AS active_count,
            COUNT(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM copyright_legal_hold_restrictions b
              WHERE b.copyright_restriction_id = r.id
                AND b.copyright_notice_legal_hold_assessment_id = $2::uuid
            ))::int AS bound_count
          FROM copyright_restrictions r
          WHERE r.copyright_notice_target_id = ANY($1::uuid[])
            AND r.lifted_at IS NULL`,
          [holds.chunkTargetIds, holds.assessmentId],
        )
        assert.deepEqual(stateRows[0], { active_count: 100, bound_count: 100 })
        await tx.rollback()
      },
      undefined,
      HOLDS_OP,
    )
  } finally {
    process.env = previousEnv
    await holds.cleanup()
  }

  const recovery = await seedCopyrightDecisionRecovery()
  try {
    const firstEndCursor = await captureRecoveryPage({
      scenario: RECOVERY_FIRST_SCENARIO,
      tag: 'first',
      seededRows: recovery.seededRows,
      expectedIds: recovery.unassessedSubmissionIds.slice(0, PAGE_SIZE),
      // Page 1 walks the assessed prefix until https://github.com/vouchington/vouchington/issues/6812 adds a partial index.
      maxSubmissions: 32_405,
    })
    await captureRecoveryPage({
      scenario: RECOVERY_CONTINUATION_SCENARIO,
      tag: 'continuation',
      seededRows: recovery.seededRows,
      expectedIds: recovery.unassessedSubmissionIds.slice(PAGE_SIZE, PAGE_SIZE * 2),
      after: firstEndCursor,
      maxSubmissions: 405,
    })
    // Gates the documented non-interleaved trade-off: Arm 1 probes all 500 email-only rows on
    // uq_copyright_notice_form_intakes__submission_id before stopping on the 110-row form stop
    // at LIMIT 101, while Arm 2 reads 101 email links/receipts immediately.
    await captureRecoveryPage({
      scenario: RECOVERY_EMAIL_TAIL_SCENARIO,
      tag: 'email-tail',
      seededRows: recovery.seededRows,
      expectedIds: recovery.emailOnlyTailIds.slice(0, PAGE_SIZE),
      after: encodeCursor({ id: recovery.emailOnlyTailCursor }),
      maxSubmissions: 702,
    })
  } finally {
    await recovery.cleanup()
  }
}
