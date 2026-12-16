import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { runDataRetentionCleanup } from '@services/data-retention'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const operation = 'cleanupMembershipProviderEvidence'
const evidenceTable = 'membership_provider_evidence_records'
const pageSize = 40
const rowCount = 2_500
// Keep this corpus behind the windows used by the other membership scenarios.
const now = new Date('2000-01-01T00:00:00Z')
const stages = [
  [
    'rejected',
    'membership-rejected-evidence-retention',
    'idx_membership_provider_evidence_records__rejected_at',
  ],
  [
    'verified',
    'membership-verified-evidence-retention',
    'idx_membership_provider_evidence_records__verified_received_at',
  ],
] as const

export async function runMembershipProviderEvidenceRetentionScenarios(): Promise<void> {
  await write(sql`/* seedMembershipProviderEvidenceRetention */
    WITH context AS MATERIALIZED (
      SELECT fn_upsert_membership_provider_context_id('apple_app_store', 'test', 'explain.evidence.retention') AS id
    )
    INSERT INTO membership_provider_evidence_records (
      membership_provider_context_id, evidence_lookup_sha256, encrypted_evidence,
      received_at, verified_at, rejected_at
    )
    SELECT context.id, encode(digest('explain-evidence-retention-' || n, 'sha256'), 'hex'),
      decode('01', 'hex'), receipt.at,
      CASE WHEN n % 2 = 0 THEN receipt.at END,
      CASE WHEN n % 2 = 1 THEN receipt.at END
    FROM context CROSS JOIN generate_series(1, ${rowCount * stages.length}) n
    CROSS JOIN LATERAL (
      SELECT (CASE WHEN n % 4 < 2 THEN '1992-12-01'::timestamptz
        ELSE '1999-12-31'::timestamptz END) + n * INTERVAL '1 second' AS at
    ) receipt
    ON CONFLICT (membership_provider_context_id, evidence_lookup_sha256) DO NOTHING`)
  await write(
    sql`/* analyzeMembershipProviderEvidenceRetention */ ANALYZE membership_provider_evidence_records`,
  )

  for (const [kind, scenario, index] of stages) {
    registerScenarioContract(scenario, {
      seededRows: { [evidenceTable]: rowCount * stages.length },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'noSeqScan', relation: evidenceTable },
        { kind: 'usesIndexes', indexes: [index], maxRows: pageSize },
        // The plan counts the window scan, the primary-key probe, and DELETE RETURNING.
        { kind: 'maxProcessedRows', relation: evidenceTable, max: 3 * pageSize },
        { kind: 'maxInputRows', nodeType: 'Sort', max: pageSize },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const result = await runDataRetentionCleanup(
          { batchSize: pageSize, maxBatches: 1 },
          { membershipProviderEvidence: { kind, now } },
        )
        assert.equal(result.scanned, pageSize)
        assert.equal(result.deleted, pageSize)
        assert.ok(result.next)
      },
      undefined,
      operation,
      {
        localSettings: {
          enable_seqscan: 'off',
          'app.membership_provider_evidence_retention': 'on',
        },
      },
    )
  }
}
