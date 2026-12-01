import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import { copyrightConfig } from '@services/copyright-notices/config'
import { searchPendingCopyrightEnforcementAssessmentIds } from '@services/copyright-notices/enforcement-pending'
import { getCopyrightSweepLimits } from '@services/copyright-notices/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  PENDING_ENFORCEMENT_DECOYS,
  seedCopyrightPendingEnforcement,
} from '../seed-data/copyright-pending-enforcement.mts'

const operation = 'searchPendingCopyrightEnforcementAssessmentIds'

// A backlog one hundred pages deep, as after an enforcement outage. The page's LIMIT then cuts a small
// fraction of the estimated result, so the sort-free index walk is an order of magnitude cheaper
// than any plan that sorts the whole pending set. A two-page backlog left the Sort alternative
// within 15% of the index walk, and a statistics shift between runs flipped the plan.
const PENDING_BACKLOG_PAGES = 100

const BACKLOG_TABLES = `copyright_notices, copyright_notice_submissions, copyright_notice_targets,
  copyright_notice_target_images, copyright_notice_form_intakes, copyright_notice_form_screenings,
  copyright_notice_form_screening_attempts, copyright_notice_delivery_work_items,
  copyright_notice_delivery_recipients`

async function analyzeCopyrightPendingEnforcementTables() {
  await write(`/* analyzeCopyrightPendingEnforcement */ ANALYZE ${BACKLOG_TABLES}`)
  // The query also reads these tables, which the fixture leaves empty. Until something analyzes
  // them the planner uses defaults that autovacuum timing replaces mid-run, and the estimated
  // row count the LIMIT is weighed against swings with it.
  await write(`/* analyzeCopyrightPendingEnforcementEmptyRelations */
    ANALYZE user_suspensions, copyright_restrictions, copyright_territorial_redress_requests,
      copyright_notice_form_intake_reviews`)
}

export async function runCopyrightPendingEnforcementScenarios() {
  const { batchSize: limit } = getCopyrightSweepLimits('enforcement')
  assert.equal(limit, 100)
  await copyrightConfig.waitForInitialization()
  const fixture = await seedCopyrightPendingEnforcement(PENDING_BACKLOG_PAGES * limit + 1)
  const restore = overrideDynamicConfigFieldsForTest(copyrightConfig, {
    automaticProvisionalWithholding: true,
    automaticProvisionalWithholdingSince: fixture.since.toISOString(),
    automaticWithholdingMinTrustTier: 2,
    automaticWithholdingMinAccountAgeDays: 7,
    automaticWithholdingClaimantDailyCap: 5,
    automaticWithholdingPosterDailyCap: 3,
  })
  try {
    await analyzeCopyrightPendingEnforcementTables()
    const cursor: { after?: string } = {}
    for (const [index, suffix] of ['first', 'continuation'].entries()) {
      const expected = fixture.pendingIds.slice(index * limit, (index + 1) * limit)
      const scenario = `copyright-pending-enforcement-${suffix}`
      registerScenarioContract(scenario, {
        seededRows: fixture.seededRows,
        expectations: [
          { kind: 'queryBinds', token: 'LIMIT' },
          {
            kind: 'usesIndexes',
            indexes: ['idx_copyright_notice_submissions__pending_enforcement'],
            noSort: true,
          },
          // The partial index excludes the non-compliant decoy cohort; the first page crosses the
          // two remaining compliant decoy cohorts (before-since and superseded screening) plus
          // limit + 1 rows.
          {
            kind: 'maxProcessedRows',
            relation: 'copyright_notice_submissions',
            max: index === 0 ? 2 * PENDING_ENFORCEMENT_DECOYS + limit + 1 : limit + 1,
          },
          // Evaluating received_at >= since before fn_current_copyright_form_screening skips the
          // before-since cohort, leaving only the superseded-screening decoys plus limit + 1 rows.
          {
            kind: 'maxFunctionCalls',
            function: 'fn_current_copyright_form_screening',
            max: index === 0 ? PENDING_ENFORCEMENT_DECOYS + limit + 1 : limit + 1,
          },
          { kind: 'maxInputRows', nodeType: 'Sort', max: 0 },
          { kind: 'custom', name: 'copyrightPendingEnforcementBuffers' },
        ],
      })
      await runAndCapture(
        scenario,
        async () => {
          const page = await searchPendingCopyrightEnforcementAssessmentIds({
            after: cursor.after,
            limit,
          })
          assert.deepEqual(page, {
            results: expected,
            page_info: {
              has_next_page: true,
              start_cursor: encodeCursor({ id: expected[0]! }),
              end_cursor: encodeCursor({ id: expected.at(-1)! }),
            },
          })
          cursor.after = page.page_info.end_cursor!
        },
        suffix,
        operation,
        { exactCapturedNames: [operation] },
      )
    }
  } finally {
    restore()
    await fixture.cleanup()
    // Cleanup deletes the backlog but leaves its dead tuples and the statistics that describe it,
    // and the scenarios that follow in this shard read the same tables through
    // fn_current_copyright_form_screening. Vacuum so they plan and scan the emptied tables.
    await write(`/* vacuumCopyrightPendingEnforcement */ VACUUM (ANALYZE) ${BACKLOG_TABLES}`)
  }
}
