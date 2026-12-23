import { ADMIN_AUTH_STATE, AUTH_STATE } from '../auth-state.mts'

const DYNAMIC_PART = /\[[^\]]+\]/g

// No id, slug, username, hostname or URL can contain a space, so every page has to refuse this.
const IMPOSSIBLE_VALUE = 'not%20a%20real%20value'

export const MALFORMED_LINKS_PER_TEST = 15

export const MALFORMED_LINK_VIEWERS = [
  { name: 'signed out', storageState: { cookies: [], origins: [] } },
  { name: 'member', storageState: AUTH_STATE },
  { name: 'administrator', storageState: ADMIN_AUTH_STATE },
]

export function countDynamicParts(pattern: string): number {
  return pattern.match(DYNAMIC_PART)?.length ?? 0
}

/** Replaces every dynamic part, such as `[id]`, with a value no page can accept. */
export function malformedLink(pattern: string): string {
  return pattern.replaceAll(DYNAMIC_PART, IMPOSSIBLE_VALUE)
}
