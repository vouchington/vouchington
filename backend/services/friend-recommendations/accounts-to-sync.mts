import { read } from '@data-stores/psql'
import { readKeysetPages } from '@data-stores/psql/keyset-pages'
import { getFriendsDispatchLimits } from './work-limits.mts'
import { assertFriendSyncProvider, type FriendSyncProvider } from '@voucha/config/friend-sync'
import type { CursorRunResult } from '@data-stores/psql/bounded-cursor-api'

export type AccountToSync = { id: string; eligible: boolean }
export type AccountSyncSweepOptions = {
  sweepStartedAt?: string
  afterId?: string
  upperId?: string | null
  limits?: ReturnType<typeof getFriendsDispatchLimits>
  onComplete?: (result: CursorRunResult<AccountToSync>) => void
}
export type { FriendSyncProvider }

export async function getFriendAccountSweepUpperId(
  provider: FriendSyncProvider,
): Promise<string | null> {
  assertFriendSyncProvider(provider)
  const { rows } = await read<{ id: string }>(
    `/* getFriendAccountSweepUpperId */ SELECT id FROM ${provider}_accounts ORDER BY id DESC LIMIT 1`,
  )
  return rows[0]?.id ?? null
}

export async function getFriendSyncProviderUserId(
  provider: FriendSyncProvider,
  accountId: string,
): Promise<string | null> {
  assertFriendSyncProvider(provider)
  const { rows } = await read<{ provider_user_id: string }>(
    `/* getFriendSyncProviderUserId */ SELECT account.${provider}_user_id AS provider_user_id
     FROM ${provider}_accounts account
     JOIN users linked_user ON linked_user.id = account.user_id
     WHERE account.id = $1::uuid AND linked_user.deleted_at IS NULL`,
    [accountId],
  )
  return rows[0]?.provider_user_id ?? null
}

async function* streamAccounts(
  provider: FriendSyncProvider,
  options: AccountSyncSweepOptions,
): AsyncGenerator<AccountToSync, CursorRunResult<AccountToSync>, void> {
  const limits = options.limits ?? getFriendsDispatchLimits(provider)
  const sweepStartedAt = options.sweepStartedAt ?? new Date().toISOString()
  const upperId =
    options.upperId !== undefined ? options.upperId : await getFriendAccountSweepUpperId(provider)
  if (upperId === null) {
    const result: CursorRunResult<AccountToSync> = { rowsRead: 0, hasMore: false }
    options.onComplete?.(result)
    return result
  }
  let rowsRead = 0
  let lastRow: AccountToSync | undefined
  // The pages' own SQL LIMIT caps physical rows, so an exact-full run needs an empty
  // continuation instead of an out-of-budget lookahead.
  const result = (): CursorRunResult<AccountToSync> => ({
    rowsRead,
    hasMore: rowsRead === limits.maxRows,
    ...(lastRow && { lastRow }),
  })
  try {
    // Each page's query finishes before its accounts are yielded, so the consumer holds no
    // connection while it enqueues and saves progress.
    const pages = readKeysetPages<AccountToSync>({
      batchSize: limits.batchSize,
      maxRows: limits.maxRows,
      readPage: (after, limit) =>
        readAccountPage(provider, {
          upperId,
          afterId: after?.id ?? options.afterId ?? '00000000-0000-0000-0000-000000000000',
          sweepStartedAt,
          limit: Math.min(limit, limits.maxRows - rowsRead),
        }),
    })
    for await (const page of pages) {
      for (const account of page) {
        rowsRead += 1
        lastRow = account
        yield account
      }
    }
    return result()
  } finally {
    options.onComplete?.(result())
  }
}

/** One page of the sweep in id order. Ineligible rows are returned so the walk passes them. */
async function readAccountPage(
  provider: FriendSyncProvider,
  page: { upperId: string; afterId: string; sweepStartedAt: string; limit: number },
): Promise<AccountToSync[]> {
  const { rows } = await read<AccountToSync>(
    `/* streamAccountsToSync */ SELECT id,
       (created_at <= $3::timestamptz
        AND user_id IS NOT NULL AND access_token_ciphertext IS NOT NULL
        ${provider === 'x' ? 'AND (access_token_expires_at IS NULL OR access_token_expires_at > $3::timestamptz OR refresh_token_ciphertext IS NOT NULL)' : ''}
        AND (friends_synced_at IS NULL OR friends_synced_at < $3::timestamptz - INTERVAL '24 hours')) AS eligible
     FROM ${provider}_accounts
     WHERE id <= $1::uuid AND id > $2::uuid
     ORDER BY id LIMIT $4`,
    [page.upperId, page.afterId, page.sweepStartedAt, page.limit],
  )
  return rows
}

export function streamFacebookAccountsToSync(options: AccountSyncSweepOptions = {}) {
  return streamAccounts('facebook', options)
}
export function streamXAccountsToSync(options: AccountSyncSweepOptions = {}) {
  return streamAccounts('x', options)
}
export function streamGithubAccountsToSync(options: AccountSyncSweepOptions = {}) {
  return streamAccounts('github', options)
}
