export const FRIEND_SYNC_PROVIDERS = ['facebook', 'x', 'github'] as const
export type FriendSyncProvider = (typeof FRIEND_SYNC_PROVIDERS)[number]

export function assertFriendSyncProvider(provider: FriendSyncProvider): void {
  if (!FRIEND_SYNC_PROVIDERS.includes(provider)) {
    throw new Error(`Unknown friend sync provider: ${provider}`)
  }
}
