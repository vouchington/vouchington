import assert from 'http-assert'
import { createCodedError } from '@vouchington/sentry'
import { isHttpUrlWithoutFragment } from '@modules/utils'
import { PROFILE_LINK_HANDLE_INVALID } from '@modules/on-error/error-codes'
import { PROFILE_LINK_TEXT_MAX_LENGTH } from '@ts-shared/utils/validation-core'

export type ProfileLinkType =
  | 'url'
  | 'twitter'
  | 'facebook'
  | 'instagram'
  | 'github'
  | 'linkedin'
  | 'youtube'
  | 'tiktok'

export type CreateProfileLinkInput = {
  link_type: ProfileLinkType
  url?: string | null
  handle?: string | null
  name?: string | null
  image_id?: string | null
}

export type UpdateProfileLinkInput = Omit<CreateProfileLinkInput, 'link_type'>

const validLinkTypes: ProfileLinkType[] = [
  'url',
  'twitter',
  'facebook',
  'instagram',
  'github',
  'linkedin',
  'youtube',
  'tiktok',
]
// The handle becomes a path segment, so one made only of dots would point somewhere else.
const validHandlePattern = /^(?!\.+$)[a-zA-Z0-9_.-]+$/

export function assertProfileLinkType(linkType: ProfileLinkType): void {
  assert(validLinkTypes.includes(linkType), 400, 'Invalid link_type')
}

export function validateProfileLinkFields(
  linkType: ProfileLinkType,
  url: string | null | undefined,
  handle: string | null | undefined,
): void {
  if (linkType === 'url') {
    assert(typeof url === 'string' && url.length > 0, 400, 'url is required for link_type url')
    validateProfileUrl(url)
  } else {
    requireProfileLinkHandle(handle)
    validateProfileLinkHandle(handle)
  }
}

/** A platform link without a handle has no address, so the public profile would hide it. */
export function requireProfileLinkHandle(
  handle: string | null | undefined,
): asserts handle is string {
  if (!handle)
    throw createCodedError(
      400,
      'handle is required for a platform link',
      PROFILE_LINK_HANDLE_INVALID,
    )
}

export function validateProfileLinkHandle(handle: string): void {
  if (!validHandlePattern.test(handle))
    throw createCodedError(
      400,
      'handle must only contain letters, numbers, dots, underscores, and hyphens',
      PROFILE_LINK_HANDLE_INVALID,
    )
}

type ProfileLinkText = Pick<UpdateProfileLinkInput, 'handle' | 'name'>

/**
 * Drops the spaces around a link's label and handle, and a handle's leading @.
 * Refuses text the columns cannot hold.
 */
export function normalizeProfileLinkText(input: ProfileLinkText): ProfileLinkText {
  const normalized: ProfileLinkText = {}
  for (const field of ['handle', 'name'] as const) {
    if (input[field] === undefined) continue
    const trimmed = input[field]?.trim() ?? ''
    const text = field === 'handle' ? trimmed.replace(/^@/, '') : trimmed
    assert(
      Array.from(text).length <= PROFILE_LINK_TEXT_MAX_LENGTH,
      422,
      `${field} must be ${PROFILE_LINK_TEXT_MAX_LENGTH} characters or fewer`,
    )
    normalized[field] = text || null
  }
  return normalized
}

export function validateProfileUrl(url: string): void {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    assert(false, 400, 'url must be a valid URL')
  }
  assert(
    parsed.protocol === 'http:' || parsed.protocol === 'https:',
    400,
    'url must use http or https',
  )
  assert(parsed.hash === '', 400, 'url must be a valid URL without a fragment')
  assert(isHttpUrlWithoutFragment(url), 400, 'url must be a valid URL')
}
