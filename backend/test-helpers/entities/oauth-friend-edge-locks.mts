import { beginTransaction, read, type OwnedTransaction } from '@data-stores/psql'

type FriendProvider = 'facebook' | 'github' | 'x'

function accountShareLockStatement(provider: FriendProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* holdTestOAuthAccountRow */ SELECT id FROM facebook_accounts
       WHERE id = $1::uuid FOR SHARE`
    case 'github':
      return `/* holdTestOAuthAccountRow */ SELECT id FROM github_accounts
       WHERE id = $1::uuid FOR SHARE`
    case 'x':
      return `/* holdTestOAuthAccountRow */ SELECT id FROM x_accounts
       WHERE id = $1::uuid FOR SHARE`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

function accountUpdateLockStatement(provider: FriendProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* holdTestOAuthAccountRow */ SELECT id FROM facebook_accounts
       WHERE id = $1::uuid FOR UPDATE`
    case 'github':
      return `/* holdTestOAuthAccountRow */ SELECT id FROM github_accounts
       WHERE id = $1::uuid FOR UPDATE`
    case 'x':
      return `/* holdTestOAuthAccountRow */ SELECT id FROM x_accounts
       WHERE id = $1::uuid FOR UPDATE`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

export async function getTestFriendSyncStartTime(): Promise<string> {
  const { rows } = await read<{ now: string }>(
    '/* getTestFriendSyncStartTime */ SELECT CURRENT_TIMESTAMP::text AS now',
    [],
  )
  return rows[0]!.now
}

export async function holdTestOAuthAccountRow(
  provider: FriendProvider,
  accountId: string,
  mode: 'SHARE' | 'UPDATE',
): Promise<{ query: OwnedTransaction; release: () => Promise<void> }> {
  const query = await beginTransaction()
  try {
    const { rows } = await query(
      mode === 'SHARE' ? accountShareLockStatement(provider) : accountUpdateLockStatement(provider),
      [accountId],
    )
    if (!rows[0]) throw new Error('OAuth account row to lock is missing')
  } catch (err) {
    await query.rollback()
    throw err
  }
  return { query, release: () => query.commit() }
}
