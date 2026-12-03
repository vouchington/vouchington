import { getTransactionClient, type TransactionQuery } from '@data-stores/psql'

// Keep the fixture visible to EXPLAIN while undoing the measured service call's writes.
export async function withRolledBackCapture<T>(
  transaction: TransactionQuery,
  capture: () => Promise<T>,
): Promise<T> {
  const client = getTransactionClient(transaction)
  await client.query('/* beginScenarioCapture */ SAVEPOINT scenario_capture')
  try {
    return await capture()
  } finally {
    await client.query('/* rollbackScenarioCapture */ ROLLBACK TO SAVEPOINT scenario_capture')
    await client.query('/* releaseScenarioCapture */ RELEASE SAVEPOINT scenario_capture')
  }
}

// Keep a shared fixture transaction usable after a scenario error so later scenarios still run.
export async function withScenarioSavepoint(
  transaction: TransactionQuery | undefined,
  run: () => Promise<void>,
): Promise<void> {
  if (!transaction) return run()
  const client = getTransactionClient(transaction)
  await client.query('/* beginExplainScenarioSavepoint */ SAVEPOINT explain_scenario_capture')
  try {
    await run()
    await client.query(
      '/* releaseExplainScenarioSavepoint */ RELEASE SAVEPOINT explain_scenario_capture',
    )
  } catch (err) {
    await client.query(
      '/* rollbackExplainScenarioSavepoint */ ROLLBACK TO SAVEPOINT explain_scenario_capture',
    )
    await client.query(
      '/* releaseExplainScenarioSavepoint */ RELEASE SAVEPOINT explain_scenario_capture',
    )
    throw err
  }
}
