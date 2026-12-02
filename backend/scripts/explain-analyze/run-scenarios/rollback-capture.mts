import type { TransactionQuery } from '@data-stores/psql'

// Keep the fixture visible to EXPLAIN while undoing the measured service call's writes.
export async function withRolledBackCapture<T>(
  transaction: TransactionQuery,
  capture: () => Promise<T>,
): Promise<T> {
  const { client } = transaction
  await client.query('/* beginScenarioCapture */ SAVEPOINT scenario_capture')
  try {
    return await capture()
  } finally {
    await client.query('/* rollbackScenarioCapture */ ROLLBACK TO SAVEPOINT scenario_capture')
    await client.query('/* releaseScenarioCapture */ RELEASE SAVEPOINT scenario_capture')
  }
}
