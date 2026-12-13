import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { getMcpAdmissionUser } from '@services/mcp-tools'
import { registerScenarioContract } from '../plan-expectations.mts'
import { seedUuid } from '../seed-data/common.mts'
import { runAndCapture, seedUser } from '../run-support.mts'

/** Two keyed actor projections; execution independently authorizes a fresh primary actor. */
export async function runMcpAdmissionScenario(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    const { rows: suspensions } = await transaction<{ id: string }>(
      `/* seedMcpAdmissionSuspensions */
       INSERT INTO user_suspensions (user_id, reason)
       SELECT $1::uuid, 'EXPLAIN admission fixture'
       FROM generate_series(1, 1000)
       RETURNING id`,
      [seedUser.id],
    )
    assert.equal(suspensions.length, 1000)
    // Each reporter has older revoked history followed by two active penalties.
    const reporters = Array.from({ length: 1000 }, (_, i) => seedUuid(i, '01'))
    await transaction(
      `/* seedMcpAdmissionPenalties */
       INSERT INTO report_abuse_penalties (user_id, reason, revoked_at)
       SELECT reporter, 'EXPLAIN admission fixture', CASE WHEN n <= 2 THEN now() END
       FROM unnest($1::uuid[]) reporter CROSS JOIN generate_series(1, 4) n
       ORDER BY n, reporter`,
      [reporters],
    )
    await transaction('/* analyzeMcpAdmission */ ANALYZE user_suspensions, report_abuse_penalties')
    registerScenarioContract('mcp-admission-user', {
      seededRows: { user_suspensions: 1000, report_abuse_penalties: reporters.length * 4 },
      expectations: [
        {
          kind: 'usesIndexes',
          indexes: ['users_pkey', 'idx_user_suspensions__user'],
          noSort: true,
        },
        { kind: 'maxProcessedRows', relation: 'users', max: 2 },
        { kind: 'maxProcessedRows', relation: 'user_suspensions', max: 1 },
      ],
      forbidSequentialScans: ['users', 'user_suspensions'],
    })
    await runAndCapture(
      'mcp-admission-user',
      async () => {
        const actor = await getMcpAdmissionUser(seedUser.id, { query: transaction })
        assert.equal(actor?.id, seedUser.id)
        assert.equal(actor.is_suspended, true)
        assert(actor.bad_faith_reporter_at)
      },
      undefined,
      'getMcpAdmissionUser',
      { transaction },
    )
  } finally {
    await write(
      '/* analyzeMcpAdmissionCleanup */ VACUUM (ANALYZE) user_suspensions, report_abuse_penalties',
    )
  }
}
