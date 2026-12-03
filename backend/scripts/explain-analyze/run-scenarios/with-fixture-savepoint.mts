import { getTransactionClient, type TransactionQuery } from '@data-stores/psql'

/** Restore the fixture after the observed write so EXPLAIN can replay it from the same state. */
export async function withFixtureSavepoint(
  transaction: TransactionQuery,
  capture: () => Promise<void>,
): Promise<void> {
  const client = getTransactionClient(transaction)
  // The control statements are outside query capture, just like the replay's savepoint.
  await client.query('/* beginObservedFixtureWrite */ SAVEPOINT explain_fixture_write')
  try {
    await capture()
  } finally {
    await client.query(
      '/* rollbackObservedFixtureWrite */ ROLLBACK TO SAVEPOINT explain_fixture_write',
    )
    await client.query('/* releaseObservedFixtureWrite */ RELEASE SAVEPOINT explain_fixture_write')
  }
}
