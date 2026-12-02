import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import assert from 'node:assert/strict'
import { expireDataRequests } from '@services/account-data-requests/update'
import { claimRecoverableDataRequests } from '@services/account-data-requests/recovery'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { withRolledBackCapture } from './rollback-capture.mts'
import { resolveSeedAnchor, SEED_ANCHOR_DATE_ENV } from '../seed-data/seed-anchor.mts'

export async function runAccountDataExportScenarios(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    await captureExpiry(transaction)
    await captureRecovery(transaction)
  } finally {
    // ANALYZE updates relation tuple counts even inside a rolled-back transaction.
    await write('/* analyzeAccountDataExportRestoreStats */ ANALYZE user_data_requests')
  }
}

async function captureExpiry(transaction: TransactionQuery) {
  await seedExpiredExports(transaction)
  await transaction(`/* analyzeExplainExpiredExports */ ANALYZE user_data_requests`)
  registerScenarioContract('account-data-export-expiry', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['user_data_requests__default_expires_at_id_idx'] },
      { kind: 'maxProcessedRows', relation: 'user_data_requests', max: 30 },
    ],
    seededRows: { user_data_requests: 20_222 },
    crossPartition: {
      user_data_requests: 'An export expiry can be extended beyond its request ID range.',
    },
  })
  await runAndCapture(
    'account-data-export-expiry',
    () =>
      withRolledBackCapture(transaction, async () => {
        const expired = await expireDataRequests(10, undefined, { query: transaction })
        assert.equal(expired.length, 10, 'The seeded expiry page must clear ten old exports')
        const { rows } = await transaction<{ expired: string; future: string }>(
          `/* assertExplainExpiredExports */
          SELECT count(*) FILTER (WHERE expires_at < NOW() AND s3_key IS NULL)::text AS expired,
            count(*) FILTER (WHERE expires_at > NOW() AND s3_key IS NOT NULL)::text AS future
          FROM user_data_requests
          WHERE id >= '019e0000-7c07-7000-8000-000000000000'::uuid
            AND id < '019e0000-7c07-7000-8000-000000000020'::uuid`,
        )
        assert.equal(Number(rows[0]?.expired), 10)
        assert.equal(Number(rows[0]?.future), 10)
      }),
    undefined,
    'expireDataRequests',
    { transaction },
  )
}

async function captureRecovery(transaction: TransactionQuery) {
  await seedExportRecoveryFixtures(transaction)
  await transaction(`/* analyzeExplainExportRecovery */ ANALYZE user_data_requests`)
  registerScenarioContract('account-data-export-recovery', {
    // The deleted-user UPDATE has no RETURNING rows; the callback verifies both writes.
    allowEmptyResult: true,
    expectations: [
      {
        // Stall compares dispatched_at with now(), so that predicate cannot be indexed.
        // idx_user_data_requests__nonterminal_id orders unfinished rows; this gate stays at 500.
        kind: 'usesIndexes',
        indexes: ['user_data_requests__default_id_idx', 'user_data_requests__default_pkey'],
        anyOf: true,
      },
      { kind: 'maxProcessedRows', relation: 'user_data_requests', max: 500 },
    ],
    seededRows: { user_data_requests: 20_322, users: 20_000 },
    crossPartition: {
      user_data_requests:
        'Stalled and orphan exports can occur across all retained request ID ranges.',
    },
  })
  await runAndCapture(
    'account-data-export-recovery',
    () =>
      withRolledBackCapture(transaction, async () => {
        const result = await claimRecoverableDataRequests(undefined, 200, { query: transaction })
        assert.equal(result.requests.length, 100, 'The active recovery page must claim 100 rows')
        const { rows } = await transaction<{
          count: string
        }>(`/* assertExplainOrphanExportRecovery */
          SELECT count(*)::text AS count FROM user_data_requests
          WHERE id >= '019e0000-7c04-7000-8000-000000000000'::uuid
            AND id < '019e0000-7c04-7000-8000-000000000100'::uuid
            AND failed_at IS NOT NULL`)
        assert.equal(Number(rows[0]?.count), 100, 'The orphan recovery page must fail 100 rows')
      }),
    undefined,
    [
      'claimRecoverableDataRequests:candidates',
      'claimRecoverableDataRequests:deletedUsers',
      'claimRecoverableDataRequests:claim',
    ],
    { transaction },
  )
}

async function seedExpiredExports(transaction: TransactionQuery): Promise<void> {
  const anchor = new Date(resolveSeedAnchor(process.env[SEED_ANCHOR_DATE_ENV]).dayAnchorMs)
  await transaction(
    `/* seedExplainExpiredExports */
    INSERT INTO user_data_requests (id, dispatched_at, processing_started_at, completed_at,
      s3_key, expires_at)
    SELECT format('019e0000-7c07-7000-8000-%s', lpad(n::text, 12, '0'))::uuid,
      NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days', NOW() - INTERVAL '1 day',
      'explain-export-' || n,
      CASE WHEN n < 10 THEN $1::timestamptz - INTERVAL '2 days'
        ELSE NOW() + INTERVAL '1 day' END
    FROM generate_series(0, 19) AS n ON CONFLICT (id) DO NOTHING`,
    [anchor],
  )
}

async function seedExportRecoveryFixtures(transaction: TransactionQuery): Promise<void> {
  // Replace the seed's general retention rows with the recovery page's precise fixture.
  await transaction(`/* resetExplainExportRecovery */
    DELETE FROM user_data_requests
    WHERE (id >= '019e0000-7c04-7000-8000-000000000000'::uuid
      AND id < '019e0000-7c04-7000-8000-000000000100'::uuid)
      OR (id >= '019e0000-7c06-7000-8000-000000000000'::uuid
        AND id < '019e0000-7c06-7000-8000-000000000100'::uuid)`)
  await transaction(`/* seedExplainExportRecovery:orphans */
    INSERT INTO user_data_requests (id, dispatched_at)
    SELECT format('019e0000-7c04-7000-8000-%s', lpad(n::text, 12, '0'))::uuid,
      NOW() - INTERVAL '1 day'
    FROM generate_series(0, 99) AS n`)
  await transaction(`/* seedExplainExportRecovery:active */
    INSERT INTO user_data_requests (id, user_id, dispatched_at)
    SELECT format('019e0000-7c06-7000-8000-%s', lpad(n::text, 12, '0'))::uuid,
      format('019e0000-0100-7000-8000-%s', lpad(n::text, 12, '0'))::uuid,
      NOW() - INTERVAL '1 day'
    FROM generate_series(0, 99) AS n`)
}
