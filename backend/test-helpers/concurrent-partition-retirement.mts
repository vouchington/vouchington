import { randomInt } from 'node:crypto'
import { onTestFinished } from 'vitest'
import { advisoryLockPool, beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import { checkoutPoolClient } from '@data-stores/psql/checkout-pool-client'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import {
  buildMonthlyPartitionName,
  expectedMonthlyPartitionBound,
  parseMonthlyPartitionName,
} from '@vouchington/postgres/partitions'
import { rejectQuery } from './injected-failures.mts'

const table = 'reporting_source_day_events'
const fixtureConstraint = 'reporting_retirement_test_fixture'

type CleanupFixture = (
  candidate: { table: string; partition: string; upperBound: Date },
  date: Date,
) => Promise<void>

export async function recoverReportingRetirementFixtures(cleanup: CleanupFixture) {
  const { rows } = await write<{ partition: string }>(
    `/* recoverReportingRetirementFixtures */
    SELECT child.relname::text AS partition
    FROM pg_constraint AS fixture
    JOIN pg_class AS child ON child.oid = fixture.conrelid
    LEFT JOIN pg_inherits AS inheritance ON inheritance.inhrelid = child.oid
    WHERE fixture.conname = $1
      AND child.relnamespace = current_schema()::regnamespace
    ORDER BY (inheritance.inhdetachpending IS TRUE) DESC, child.relname
    LIMIT 10`,
    [fixtureConstraint],
  )
  for (const { partition } of rows) {
    const month = parseMonthlyPartitionName(partition)
    if (month?.table !== table || month.year < 2100 || month.year >= 2900) continue
    await cleanup(
      { table, partition, upperBound: new Date(Date.UTC(month.year, month.month, 1)) },
      new Date(Date.UTC(month.year + 2, 0, 1)),
    )
  }
}

export async function createConcurrentRetirementFixture(cleanup: CleanupFixture) {
  const year = randomInt(2100, 2900)
  const partition = buildMonthlyPartitionName(table, year, 1)
  const sibling = buildMonthlyPartitionName(table, year, 2)
  const candidate = { table, partition, upperBound: new Date(Date.UTC(year, 1, 1)) }
  const referenceDate = new Date(Date.UTC(year + 2, 0, 1))
  const retiredId = getMinUuidv7ForDate(new Date(Date.UTC(year, 0, 15)))
  const siblingId = getMinUuidv7ForDate(new Date(Date.UTC(year, 1, 15)))

  async function pending() {
    const { rows } = await write<{ pending: boolean }>(
      `/* testConcurrentMonthlyRetirement:pending */
      SELECT inhdetachpending AS pending FROM pg_inherits WHERE inhrelid = to_regclass($1)`,
      [partition],
    )
    return rows[0]?.pending
  }
  async function insertSibling() {
    await using writer = await beginTransaction()
    await writer(
      "/* testConcurrentMonthlyRetirement:writerDeadline */ SET LOCAL statement_timeout = '750ms'",
    )
    await writer(
      `/* testConcurrentMonthlyRetirement:insertSibling */
      INSERT INTO reporting_source_day_events (id, source_type, source_on)
      VALUES ($1, 'user_follow', $2::date)`,
      [siblingId, `${year}-02-15`],
    )
    await writer.commit()
  }

  let ownsPartitions = false
  onTestFinished(async () => {
    if (!ownsPartitions) return
    await cleanup(candidate, referenceDate)
    await cleanup(
      { table, partition: sibling, upperBound: new Date(Date.UTC(year, 2, 1)) },
      referenceDate,
    )
  })
  {
    // Exact CREATE names reserve both months atomically across processes. A collision aborts
    // both creates, and the cleanup above only runs once our reservation has committed.
    await using setup = await beginTransaction()
    const {
      rows: [slot],
    } = await setup<{ occupied: boolean }>(
      `/* testConcurrentMonthlyRetirement:slot */
      SELECT to_regclass($1) IS NOT NULL OR to_regclass($2) IS NOT NULL AS occupied`,
      [partition, sibling],
    )
    if (slot?.occupied) throw new Error(`Reporting retirement fixture month ${year} is occupied`)
    await setup(`/* testConcurrentMonthlyRetirement:createRetiring */
      CREATE TABLE ${partition} PARTITION OF reporting_source_day_events
        (CONSTRAINT ${fixtureConstraint} CHECK (true))
        ${expectedMonthlyPartitionBound(year, 1)}`)
    await setup(`/* testConcurrentMonthlyRetirement:createSibling */
      CREATE TABLE ${sibling} PARTITION OF reporting_source_day_events
        (CONSTRAINT ${fixtureConstraint} CHECK (true))
        ${expectedMonthlyPartitionBound(year, 2)}`)
    await setup(
      `/* testConcurrentMonthlyRetirement:insertOld */
      INSERT INTO reporting_source_day_events (id, source_type, source_on)
      VALUES ($1, 'user_follow', $2::date)`,
      [retiredId, `${year}-01-15`],
    )
    await setup.commit()
    ownsPartitions = true
  }
  return {
    candidate,
    referenceDate,
    pending,
    refuseDrop: rejectQuery(
      write,
      statement => statement.startsWith('/* concurrentMonthlyRetirement:drop */'),
      'interrupted before dropping the detached table',
    ),
    async interruptDetachDuringSiblingWrite<Result>(
      retire: (query: QueryExecutor) => Promise<Result>,
    ) {
      await using reader = await beginTransaction()
      await reader(
        `/* testConcurrentMonthlyRetirement:readOld */
        SELECT id FROM reporting_source_day_events WHERE id = $1`,
        [retiredId],
      )
      // Keep the standalone DDL off the writer pool so the reader and sibling can use it
      // even at PG_TEST_POOL_MAX=2. The separate primary pool runs no advisory SQL here.
      const client = await checkoutPoolClient(advisoryLockPool)
      try {
        await client.query("/* testConcurrentMonthlyRetirement:deadline */ SET lock_timeout = '1s'")
        const query: QueryExecutor = async (input, values) => {
          if (
            typeof input !== 'string' ||
            !input.startsWith('/* concurrentMonthlyRetirement:detach */')
          )
            return write(input, values)
          // The old reader keeps phase two waiting. PostgreSQL cancels that wait at lock_timeout.
          let detachFinished = false
          const detach = client.query(input).finally(() => {
            detachFinished = true
          })
          const siblingInsert = (async () => {
            // The server timeout bounds observation. The catalog becomes visible at phase one's commit.
            while (!(await pending())) {
              if (detachFinished)
                throw new Error('Detach finished before the pending phase was observed')
            }
            if (detachFinished)
              throw new Error('Detach finished before the pending phase was observed')
            await insertSibling()
            return !detachFinished
          })()
          const [detached, inserted] = await Promise.allSettled([detach, siblingInsert])
          if (inserted.status === 'rejected') throw inserted.reason
          if (!inserted.value) throw new Error('Sibling insert did not commit during detach')
          if (detached.status === 'rejected') throw detached.reason
          return detached.value
        }
        return await retire(query)
      } finally {
        // This dedicated client has a session setting for a standalone DDL statement.
        client.release(true)
      }
    },
    async siblingExists() {
      const { rowCount } = await write(
        `/* testConcurrentMonthlyRetirement:readSibling */
        SELECT 1 FROM reporting_source_day_events WHERE id = $1`,
        [siblingId],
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
