export interface BlueskyAccountInfo {
  did: string
  handle: string | null
}

/** Shown on public profiles, and only with a handle Bluesky verified. */
export interface PublicBlueskyAccount {
  did: string
  handle: string
}
