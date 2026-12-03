import { randomUUID } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { expectedMonthlyPartitionBound } from '@vouchington/postgres/partitions'
import { rejectQuery } from './injected-failures.mts'

export const concurrentRetirementCandidate = {
  table: 'session_referral_attributions',
  partition: 'session_referral_attributions__p_1991_01',
  upperBound: new Date('1991-02-01T00:00:00Z'),
}

export async function createConcurrentRetirementFixture() {
  const siblingSession = randomUUID()
  const retiredId = getMinUuidv7ForDate(new Date('1991-01-15T00:00:00Z'))
  const { partition } = concurrentRetirementCandidate
  await write(`/* testConcurrentMonthlyRetirement:create */
    CREATE TABLE ${partition} PARTITION OF session_referral_attributions
      ${expectedMonthlyPartitionBound(1991, 1)}`)
  await write(
    `/* testConcurrentMonthlyRetirement:insertOld */
    INSERT INTO session_referral_attributions (id, session_id) VALUES ($1, $2)`,
    [retiredId, randomUUID()],
  )
  async function pending() {
    const { rows } = await write<{ pending: boolean }>(
      `/* testConcurrentMonthlyRetirement:pending */
      SELECT inhdetachpending AS pending FROM pg_inherits WHERE inhrelid = to_regclass($1)`,
      [partition],
    )
    return rows[0]?.pending
  }
  return {
    refuseDrop: rejectQuery(
      write,
      statement => statement.startsWith('/* concurrentMonthlyRetirement:drop */'),
      'interrupted before dropping the detached table',
    ),
    async openReader() {
      const reader = await beginTransaction()
      try {
        await reader(
          `/* testConcurrentMonthlyRetirement:readOld */
          SELECT id FROM session_referral_attributions WHERE id = $1`,
          [retiredId],
        )
        return reader
      } catch (err) {
        await reader[Symbol.asyncDispose]()
        throw err
      }
    },
    pending,
    async waitForPendingDetach() {
      // PostgreSQL has no event for the first commit of concurrent detach.
      const deadline = performance.now() + 2_000
      while (performance.now() < deadline) {
        if (await pending()) return
      }
      throw new Error(`Retirement did not mark ${partition} pending`)
    },
    async cancelDetach() {
      const { rows } = await write<{ cancelled: boolean }>(
        `/* testConcurrentMonthlyRetirement:cancel */
        SELECT pg_cancel_backend(pid) AS cancelled
        FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()
          AND query LIKE '/* concurrentMonthlyRetirement:detach */%'
          AND query LIKE '%' || $1 || '%'
        LIMIT 1`,
        [partition],
      )
      return rows[0]?.cancelled
    },
    async insertSibling() {
      await using writer = await beginTransaction()
      await writer(
        "/* testConcurrentMonthlyRetirement:deadline */ SET LOCAL statement_timeout = '1s'",
      )
      const { rows } = await writer<{ id: string }>(
        `/* testConcurrentMonthlyRetirement:insertSibling */
        INSERT INTO session_referral_attributions (session_id) VALUES ($1) RETURNING id`,
        [siblingSession],
      )
      await writer.commit()
      return rows[0]!.id
    },
    async siblingExists(id: string) {
      const { rowCount } = await write(
        `/* testConcurrentMonthlyRetirement:readSibling */
        SELECT 1 FROM session_referral_attributions WHERE id = $1 AND session_id = $2`,
        [id, siblingSession],
      )
      return rowCount === 1
    },
    async retiredTableExists() {
      const { rows } = await write<{ exists: boolean }>(
        '/* testConcurrentMonthlyRetirement:tableExists */ SELECT to_regclass($1) IS NOT NULL AS exists',
        [partition],
      )
      return rows[0]!.exists
    },
  }
}
