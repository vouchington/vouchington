// Cache-Tag scheme for Cloudflare Workers Cache. Tags exist only so legal removal and account
// deletion can purge the edge; ordinary changes wait for the TTL.
//
// `CachedOrigin` stamps LEGAL_REMOVAL_TAG on every shared response. The app that renders a response
// about a user (web or backend) adds that user's tag as its `Cache-Tag` header, and the Worker keeps
// it. The Worker never works out what a URL shows.

import { cacheTag } from '@vouchington/utils/cache-tags'

export const LEGAL_REMOVAL_TAG = 'legal-removal'

/** Account deletion purges the id and the username, so a response may carry either. */
export const userTag = (idOrUsername: string): string => cacheTag('user', idOrUsername)
