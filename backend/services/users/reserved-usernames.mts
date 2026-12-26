import { createCodedError } from '@vouchington/sentry'
import { USERNAME_RESERVED } from '@modules/on-error/error-codes'

const RESERVED_WORDS = [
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
]

const ONLY_RESERVED_WORDS = new RegExp(`^(?:${RESERVED_WORDS.join('|')})+$`, 'i')

/**
 * True when a name reads as Vouchington staff: nothing but reserved words once separators are
 * removed (`ad-min`, `voucha-support`, `vouchasupport`). A name that adds any other word, such as
 * `admin-jane`, is allowed.
 */
export function isReservedUsername(username: string): boolean {
  return ONLY_RESERVED_WORDS.test(username.replaceAll(/[-_]/g, ''))
}

/**
 * Call where a member chooses a name, not in `validateUsername`: lookups use that one, and must
 * still find platform accounts, which are seeded with SQL and never pass through here.
 */
export function assertUsernameNotReserved(username: string): void {
  if (isReservedUsername(username)) {
    throw createCodedError(422, 'This username is reserved', USERNAME_RESERVED)
  }
}
