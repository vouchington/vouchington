import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { getBlueskyLinkedAccountForUser } from './connect.mts'

export type PublicBlueskyAccount = {
  did: string
  handle: string
}

/**
 * What a public profile shows, cached for every viewer. Linking, unlinking, suspending and deleting
 * all evict the user's caches, which includes this entry. A member without an account caches an
 * empty list, so most profiles cost no query.
 */
export async function getPublicBlueskyAccount(
  userId: string,
): Promise<PublicBlueskyAccount | null> {
  const readAccounts = caches.public_bluesky_accounts.cacheGetByAnyBatch<PublicBlueskyAccount[]>(
    // Fill from the primary so a lagging replica cannot repopulate an evicted entry.
    async ids => Promise.all(ids.map(readPublicAccounts)),
  )
  const [accounts] = await readAccounts([userId])
  return accounts?.[0] ?? null
}

// A link whose handle Bluesky could not verify is left out: a bare DID tells a reader nothing, and
// an unverified handle could name someone else.
async function readPublicAccounts(userId: string): Promise<PublicBlueskyAccount[]> {
  const account = await getBlueskyLinkedAccountForUser(userId, { query: write })
  return account?.handle ? [{ did: account.bluesky_did, handle: account.handle }] : []
}
