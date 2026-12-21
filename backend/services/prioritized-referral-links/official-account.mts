import { testCacheReads } from '@data-stores/valkey/cache'
import { getPublicUserByAny } from '@services/users'

const OFFICIAL_USERNAME = 'voucha'

// Both referral queries use the ID. A cold request can reuse its own lookup.
let loadedFor: symbol | undefined
let officialUserId: string | null = null

/** The @voucha official account id; queries compare ids, never the username. */
export async function getOfficialAccountId(): Promise<string | null> {
  const coldRequest = testCacheReads?.coldRequest
  if (officialUserId && (!coldRequest || loadedFor === coldRequest)) return officialUserId
  const user = await getPublicUserByAny(OFFICIAL_USERNAME)
  loadedFor = coldRequest
  officialUserId = user?.id ?? null
  return officialUserId
}
