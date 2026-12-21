import { beginTransaction, read, type OwnedTransaction } from '@data-stores/psql'
import { assertFriendSyncProvider, type FriendSyncProvider } from '@voucha/config/friend-sync'

export async function getTestFriendSyncStartTime(): Promise<string> {
  const { rows } = await read<{ now: string }>(
    '/* getTestFriendSyncStartTime */ SELECT CURRENT_TIMESTAMP::text AS now',
    [],
  )
  return rows[0]!.now
}

export async function holdTestOAuthAccountRow(
  provider: FriendSyncProvider,
  accountId: string,
  mode: 'SHARE' | 'UPDATE',
): Promise<{ query: OwnedTransaction; release: () => Promise<void> }> {
  const query = await beginTransaction()
  try {
    assertFriendSyncProvider(provider)
    const { rows } = await query(
      `/* holdTestOAuthAccountRow */ SELECT id FROM ${provider}_accounts
       WHERE id = $1::uuid FOR ${mode === 'SHARE' ? 'SHARE' : 'UPDATE'}`,
      [accountId],
    )
    if (!rows[0]) throw new Error('OAuth account row to lock is missing')
  } catch (err) {
    await query.rollback()
    throw err
  }
  return { query, release: () => query.commit() }
}
