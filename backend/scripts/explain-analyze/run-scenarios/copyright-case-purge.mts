import { beginTransaction, read } from '@data-stores/psql'
import assert from 'node:assert/strict'
import {
  copyrightCasePurgeAdmissionStatement,
  copyrightClaimRecoveryStatement,
} from '@services/copyright-notices/retention-case-purge-admission'
import { readCopyrightCasePartyPage } from '@services/copyright-notices/retention-case-purge-parties'
import { copyrightCasePurgeEligibilitySql } from '@services/copyright-notices/retention-case-purge-eligibility'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  PURGE_EVIDENCE_SEEDED_ROWS,
  PURGE_EVIDENCE_ARTIFACT_SEEDED_ROWS,
} from '../seed-data/copyright-case-purge-volume.mts'
import { seedPurgeCases } from '../seed-data/copyright-case-purge.mts'
const PAGE = 25
const LEGAL_ACTIVITY_INDEX = 'idx_copyright_notices__legal_activity'
export async function runCopyrightCasePurgeScenarios(): Promise<void> {
  const dueId = await seedPurgeCases()
  registerScenarioContract('copyright-case-purge-admission', {
    expectations: [
      { kind: 'usesIndexes', indexes: [LEGAL_ACTIVITY_INDEX], noSort: true },
      { kind: 'maxProcessedRows', relation: 'copyright_notices', max: PAGE },
    ],
    seededRows: { copyright_notices: 601 },
  })
  await runAndCapture(
    'copyright-case-purge-admission',
    async () => {
      const { rows } = await read<{ id: string }>(
        copyrightCasePurgeAdmissionStatement(undefined, PAGE),
      )
      assert.ok(
        rows.some(row => row.id === dueId),
        'The due case must be admitted',
      )
      assert.ok(rows.length <= PAGE)
    },
    undefined,
    'admitCopyrightCasePurgePage',
  )

  registerScenarioContract('copyright-case-purge-eligibility', {
    expectations: [{ kind: 'maxProcessedRows', relation: 'copyright_notices', max: 1 }],
    seededRows: { copyright_case_preservation_holds: 300 },
  })
  await runAndCapture(
    'copyright-case-purge-eligibility',
    async () => {
      const { rows } = await read<{ id: string }>(copyrightCasePurgeEligibilitySql(dueId))
      assert.equal(rows[0]?.id, dueId)
    },
    undefined,
    'readCopyrightCasePurgeEligibility',
  )

  const recovery = 'copyright-case-purge-claim-recovery'
  registerScenarioContract(recovery, {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_copyright_notice_storage_objects__purge_deletion'],
        noSort: true,
      },
      { kind: 'maxProcessedRows', relation: 'copyright_notice_storage_objects', max: PAGE * 2 },
    ],
    seededRows: {
      copyright_notice_storage_objects:
        PURGE_EVIDENCE_SEEDED_ROWS + PURGE_EVIDENCE_ARTIFACT_SEEDED_ROWS + 100,
    },
  })
  await runAndCapture(
    recovery,
    async () => {
      const { rows } = await read<{ notice_id: string }>(
        copyrightClaimRecoveryStatement(undefined, PAGE),
      )
      assert.equal(new Set(rows.map(row => row.notice_id)).size, PAGE)
    },
    undefined,
    'admitCopyrightCaseObjectClaimRecovery',
  )

  const parties = 'copyright-case-purge-parties'
  const { rows } = await read<{ incidents: number }>(
    `/* countCopyrightPurgePartyIncidents */
    SELECT count(*)::int AS incidents FROM copyright_repeat_infringer_incidents`,
  )
  registerScenarioContract(parties, {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'copyright_notice_party_identities', max: 202 },
      { kind: 'maxProcessedRows', relation: 'copyright_notice_submissions', max: 201 },
    ],
    seededRows: {
      copyright_notice_party_identities: 10_201,
      copyright_notice_submissions: 10_201,
      copyright_repeat_infringer_incidents: rows[0]!.incidents,
    },
  })
  await runAndCapture(
    parties,
    async () => {
      await using transaction = await beginTransaction()
      const page = await readCopyrightCasePartyPage(transaction, dueId, null)
      assert.equal(page.length, 100)
      await transaction.rollback()
    },
    undefined,
    'readCopyrightCasePurgeParties',
  )
}
