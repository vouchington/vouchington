import { getBlueskyLinkedAccountForUser } from './connect.mts'

export type PublicBlueskyAccount = {
  did: string
  handle: string
}

// What a public profile shows. A link whose handle Bluesky could not verify is left out: a bare DID
// tells a reader nothing, and an unverified handle could name someone else.
export async function getPublicBlueskyAccount(
  userId: string,
): Promise<PublicBlueskyAccount | null> {
  const account = await getBlueskyLinkedAccountForUser(userId)
  return account?.handle ? { did: account.bluesky_did, handle: account.handle } : null
}
