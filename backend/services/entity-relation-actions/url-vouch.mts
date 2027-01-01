import { moderatePublicNote } from '@services/openai-moderation/public-note'
import { validateHttpUrl } from '@modules/utils/urls'
import { bookmarkEntities } from '@services/bookmarks/upsert'
import {
  admitVoteContribution,
  assertOfficialVoteMutationAccess,
} from '@services/elections-votes/vote-handler-guards'
import { addUrl } from '@services/urls'
import { assertNotSuspended, isAdminUser } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'

/** A vouch is public like an upvote, so it needs the same standing and shares the same quota. */
export async function admitUrlVouch(currentUser: PrivateUser): Promise<void> {
  assertNotSuspended(currentUser)
  assertOfficialVoteMutationAccess(currentUser, false, false)
  await admitVoteContribution(currentUser, {
    isAdmin: isAdminUser(currentUser),
    bypassContributionGating: isAdminUser(currentUser),
  })
}

/** A scheme such as `mailto:`, but not the port in `example.com:8080/page`. */
const SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i
/** `alice@example.com` would otherwise vouch for example.com. */
const HAS_USER = /^https?:\/\/[^/?#]*@/i

/** Vouches for a link by address, adding the URL when it is new. Returns the canonical URL's id. */
export async function vouchForLink(
  currentUser: PrivateUser,
  address: string,
  urlVouchNote?: string,
): Promise<{ url_id: string }> {
  const trimmed = address.trim()
  const href = SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`
  assert(validateHttpUrl(href) && !HAS_USER.test(href), 422, 'Enter a valid web address')
  // Admission runs first: adding the URL calls a paid safety check and stores a row.
  await admitUrlVouch(currentUser)
  if (urlVouchNote) await moderatePublicNote(urlVouchNote)
  const url = await addUrl(currentUser.id, href)
  assert(url, 422, 'Enter a valid web address')
  const urlId = url.canonical_url_id ?? url.id
  await bookmarkEntities(currentUser, 'url', [{ id: urlId }], 'vouch', { urlVouchNote })
  return { url_id: urlId }
}
