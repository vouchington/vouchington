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
const HOLDS_OP = 'activateLateCopyrightLegalHoldRestrictions'
const RECOVERY_OP = 'recoverMissingCopyrightDecisionAssessments'

const MEDIA_ENFORCEMENT_ENV = {
  MEDIA_DELIVERY_EDGE_ENFORCEMENT_MODE: 'enforce',
  MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED: 'true',
  MEDIA_DELIVERY_REGISTRY_TABLE: 'explain-only',
  MEDIA_DELIVERY_REGISTRY_REGION: 'us-east-1',
  MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID: 'explain-only',
}

export async function runCopyrightDecisionRecoveryAndHoldsScenarios(): Promise<void> {
  const { batchSize } = getCopyrightSweepLimits()
  assert.equal(batchSize, PAGE_SIZE)
  const holds = await seedCopyrightLateHoldRestrictions()
  const recovery = await seedCopyrightDecisionRecovery()
  const previousEnv = process.env
  try {
    process.env = { ...previousEnv, ...MEDIA_ENFORCEMENT_ENV }
    registerScenarioContract(HOLDS_SCENARIO, {
      seededRows: holds.seededRows,
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'maxProcessedRows', relation: 'copyright_restrictions', max: 1_450 },
        { kind: 'maxProcessedRows', relation: 'copyright_notice_targets', max: 200 },
        {
          kind: 'usesIndexes',
          indexes: [
            'idx_copyright_restrictions__target',
            'idx_copyright_restrictions__one_active_per_target',
            'copyright_notice_targets_pkey',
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
        await tx.rollback()
      },
      undefined,
      HOLDS_OP,
    )

    const firstExpected = recovery.unassessedSubmissionIds.slice(0, PAGE_SIZE)
    const secondExpected = recovery.unassessedSubmissionIds.slice(PAGE_SIZE, PAGE_SIZE * 2)
    registerScenarioContract(RECOVERY_FIRST_SCENARIO, {
      seededRows: recovery.seededRows,
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        // Page 1 skips the interleaved assessed prefix on submissions_pkey, then probes only
        // unassessed intakes/links via LATERAL until LIMIT 101.
        { kind: 'maxProcessedRows', relation: 'copyright_notice_submissions', max: 35_000 },
        { kind: 'maxProcessedRows', relation: 'copyright_notice_form_intakes', max: 150 },
        { kind: 'maxProcessedRows', relation: 'copyright_notice_form_intake_reviews', max: 150 },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_email_intake_notice_links',
          max: 150,
        },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_email_intake_receipts',
          max: 150,
        },
        { kind: 'maxInputRows', nodeType: 'Sort', max: 150 },
      ],
    })
    let firstEndCursor: string | null = null
    await runAndCapture(
      RECOVERY_FIRST_SCENARIO,
      async () => {
        const page = await recoverMissingDecisionAssessments({ limit: PAGE_SIZE })
        assert.deepEqual(page, {
          results: firstExpected,
          page_info: {
            has_next_page: true,
            start_cursor: encodeCursor({ id: firstExpected[0]! }),
            end_cursor: encodeCursor({ id: firstExpected.at(-1)! }),
          },
        })
        firstEndCursor = page.page_info.end_cursor
      },
      'first',
      RECOVERY_OP,
    )
    assert.ok(firstEndCursor)

    registerScenarioContract(RECOVERY_CONTINUATION_SCENARIO, {
      seededRows: recovery.seededRows,
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        // Continuation seeks afterId directly past the assessed prefix in both arms.
        { kind: 'maxProcessedRows', relation: 'copyright_notice_submissions', max: 500 },
        { kind: 'maxProcessedRows', relation: 'copyright_notice_form_intakes', max: 150 },
        { kind: 'maxProcessedRows', relation: 'copyright_notice_form_intake_reviews', max: 150 },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_email_intake_notice_links',
          max: 150,
        },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_email_intake_receipts',
          max: 150,
        },
        { kind: 'maxInputRows', nodeType: 'Sort', max: 150 },
      ],
    })
    await runAndCapture(
      RECOVERY_CONTINUATION_SCENARIO,
      async () => {
        const page = await recoverMissingDecisionAssessments({
          limit: PAGE_SIZE,
          after: firstEndCursor!,
        })
        assert.deepEqual(page, {
          results: secondExpected,
          page_info: {
            has_next_page: true,
            start_cursor: encodeCursor({ id: secondExpected[0]! }),
            end_cursor: encodeCursor({ id: secondExpected.at(-1)! }),
          },
        })
      },
      'continuation',
      RECOVERY_OP,
    )
  } finally {
    process.env = previousEnv
    await recovery.cleanup()
    await holds.cleanup()
  }
}
