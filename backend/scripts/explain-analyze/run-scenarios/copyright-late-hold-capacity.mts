import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { activateLateCopyrightLegalHoldRestrictions } from '@services/copyright-notices/holds-late-restrictions'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedCopyrightLateHoldRestrictions } from '../seed-data/copyright-late-hold-restrictions.mts'

const HOLDS_SCENARIO = 'copyright-late-hold-restrictions-at-cap'
const HOLDS_OP = 'activateLateCopyrightLegalHoldRestrictions'

// activateLateCopyrightLegalHoldRestrictions asserts legal edge enforcement once inserted returns rows.
const MEDIA_ENFORCEMENT_ENV = {
  MEDIA_DELIVERY_EDGE_ENFORCEMENT_MODE: 'enforce',
  MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED: 'true',
  MEDIA_DELIVERY_REGISTRY_TABLE: 'explain-only',
  MEDIA_DELIVERY_REGISTRY_REGION: 'us-east-1',
  MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID: 'explain-only',
}

export async function runCopyrightLateHoldCapacity(): Promise<void> {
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
}
