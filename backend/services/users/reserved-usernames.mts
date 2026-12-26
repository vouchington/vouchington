import { createCodedError } from '@vouchington/sentry'
import { USERNAME_RESERVED } from '@modules/on-error/error-codes'

const RESERVED_WORDS: ReadonlySet<string> = new Set([
  'admin',
  'administrator',
  'help',
  'mod',
  'moderator',
  'official',
  'root',
  'security',
  'staff',
  'support',
  'system',
  'voucha',
  'vouchington',
])

/**
 * True when a name reads as Vouchington staff: a reserved word, one split by separators
 * (`ad-min`), or only reserved words (`voucha-support`). A name that adds any other word, such as
 * `admin-jane`, is allowed.
 */
export function isReservedUsername(username: string): boolean {
  const words = username.toLowerCase().split(/[-_]+/)
  return RESERVED_WORDS.has(words.join('')) || words.every(word => RESERVED_WORDS.has(word))
}

/**
 * Call where a member chooses a name, not in `validateUsername`: lookups use that one, and must
 * still find platform accounts. An account that already holds the name, in any case, keeps it.
 */
export function assertUsernameNotReserved(username: string, currentUsername?: string | null): void {
  if (username.toLowerCase() === currentUsername?.toLowerCase()) return
  if (isReservedUsername(username)) {
    throw createCodedError(422, 'This username is reserved', USERNAME_RESERVED)
  }
}
