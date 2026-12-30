import { beginTransaction, withPrimaryReads } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { createCodedError } from '@vouchington/sentry'
import {
  LANDING_PAGE_ITEMS_CHANGED,
  LANDING_PAGE_REVIEW_TOPIC_MISMATCH,
  LANDING_PAGE_SELECTION_UNAVAILABLE,
} from '@modules/on-error/error-codes'
import assert from 'http-assert'
import { isHttpUrlWithoutFragment, validateUUID } from '@modules/utils'
import { getSelectedLandingPageCandidates } from './selected-candidates.mts'
import { assertLandingPageItemLimit, LANDING_PAGE_LIMIT_MAX_VALUES } from './limits.mts'
import { resolveLandingPageWithItems } from './resolve-items.mts'
import { assertNoDuplicateSelection } from './shared.mts'
import { getLandingPageRowForUser } from './reads.mts'
import { invalidate } from '@services/entity-cache/invalidate'
import type { LandingPage, LandingPageItemInput, LandingPageWithItems } from './types.mts'
import { buildLandingPageInsertRows } from './replace-item-rows.mts'
import { replaceLandingPageItemRows } from './replace-item-writes.mts'
import { assessLandingPageLinks, registerLandingPageLinkUrls } from './link-urls.mts'

const MAX_LINK_LABEL_LENGTH = 100
const MAX_LINK_URL_LENGTH = 2048

function validateLinkLabel(label: unknown): string {
  assert(typeof label === 'string', 400, 'link label must be a string')
  const trimmed = label.trim()
  assert(trimmed.length > 0, 400, 'link label is required')
  assert(
    trimmed.length <= MAX_LINK_LABEL_LENGTH,
    400,
    `link label must be at most ${MAX_LINK_LABEL_LENGTH} characters`,
  )
  return trimmed
}

function validateLinkUrl(url: unknown): string {
  assert(typeof url === 'string', 400, 'link url must be a string')
  const trimmed = url.trim()
  assert(trimmed.length > 0, 400, 'link url is required')
  assert(
    trimmed.length <= MAX_LINK_URL_LENGTH,
    400,
    `link url must be at most ${MAX_LINK_URL_LENGTH} characters`,
  )
  assert(
    isHttpUrlWithoutFragment(trimmed),
    400,
    'link url must be a valid http or https URL without a fragment',
  )
  return trimmed
}

function changedItemsError() {
  return createCodedError(409, 'Landing page items changed', LANDING_PAGE_ITEMS_CHANGED)
}

function assertAvailable(selection: unknown): asserts selection {
  if (!selection)
    throw createCodedError(
      400,
      'A landing page selection is unavailable',
      LANDING_PAGE_SELECTION_UNAVAILABLE,
    )
}

export async function replaceMyLandingPageItems(
  userId: string,
  pageId: string,
  expectedItemIds: string[],
  items: LandingPageItemInput[],
  preloadedPage?: LandingPage,
): Promise<LandingPageWithItems> {
  // Replica lag must not reject a new page or approve a selection removed elsewhere.
  const ownerPage =
    preloadedPage ?? (await withPrimaryReads(() => getLandingPageRowForUser(userId, pageId)))
  assert(ownerPage.id === pageId && ownerPage.user_id === userId, 404, 'Landing page not found')
  assertLandingPageItemLimit(items)
  const { profileLinksById, reviewsById, referralLinksById, topicsById } = await withPrimaryReads(
    () => getSelectedLandingPageCandidates(userId, items),
  )
  for (const item of items) {
    if (item.type !== 'link') continue
    validateLinkLabel(item.label)
    validateLinkUrl(item.url)
  }
  // Keep network checks outside the transaction, but report an outdated draft first.
  const links = await assessLandingPageLinks(items).catch((err: unknown) => {
    if (err instanceof Error && 'status' in err && err.status === 400) return { error: err }
    throw err
  })
  await using query = await beginTransaction()
  // Take the version and the ordered IDs from one snapshot. The IDs catch stale
  // editors, including items removed by a cascade outside this service.
  const { rows: snapshots } = await query<{
    items_version: number
    ids: string[]
  }>(sql`/* getLandingPageItemOrder */
    SELECT page.items_version, ARRAY(
      SELECT id FROM user_landing_page_items
      WHERE landing_page_id = page.id
      ORDER BY sort_order, id
      LIMIT ${LANDING_PAGE_LIMIT_MAX_VALUES.items_per_page + 1}
    ) AS ids
    FROM user_landing_pages page
    WHERE page.id = ${pageId} AND page.user_id = ${userId}
  `)
  const snapshot = snapshots[0]
  assert(snapshot, 404, 'Landing page not found')
  // Owners cannot see unavailable selections. Compare the same projection when
  // there are extra rows so a hidden item cannot permanently block their edits.
  const current =
    snapshot.ids.length > expectedItemIds.length
      ? (await resolveLandingPageWithItems(ownerPage, { query })).items.map(item => item.id)
      : snapshot.ids
  if (
    current.length !== expectedItemIds.length ||
    current.some((id, i) => id !== expectedItemIds[i]?.toLowerCase())
  )
    throw changedItemsError()
  if ('error' in links) throw links.error
  // A cascade must report a stale list first. A missing group member or
  // soft-deleted source can leave the list IDs intact, so report those separately.
  const seenSelections = new Set<string>()

  for (const item of items) {
    if (item.type === 'profile_link') {
      validateUUID(item.profile_link_id)
      assertAvailable(profileLinksById.has(item.profile_link_id))
      assertNoDuplicateSelection('profile_link', item.profile_link_id, seenSelections)
      continue
    }
    if (item.type === 'review') {
      validateUUID(item.review_post_id)
      assertAvailable(reviewsById.has(item.review_post_id))
      assertNoDuplicateSelection('review', item.review_post_id, seenSelections)
      continue
    }
    if (item.type === 'referral_link') {
      validateUUID(item.referral_link_id)
      assertAvailable(referralLinksById.has(item.referral_link_id))
      assertNoDuplicateSelection('referral_link', item.referral_link_id, seenSelections)
      continue
    }

    if (item.type === 'link') continue

    assert(item.type === 'topic_group', 400, `Invalid item type: ${item.type}`)
    validateUUID(item.topic_id)
    assertAvailable(topicsById.has(item.topic_id))
    assertNoDuplicateSelection('topic_group', item.topic_id, seenSelections)
    assert(item.entries.length > 0, 400, 'Topic groups must contain at least one entry')

    for (const entry of item.entries) {
      if (entry.type === 'review') {
        validateUUID(entry.review_post_id)
        const review = reviewsById.get(entry.review_post_id)
        assertAvailable(review)
        if (!review.review_topic_ratings.some(topic => topic.topic_id === item.topic_id))
          throw createCodedError(
            400,
            'Review does not match the selected topic',
            LANDING_PAGE_REVIEW_TOPIC_MISMATCH,
          )
        assertNoDuplicateSelection('review', entry.review_post_id, seenSelections)
        continue
      }

      validateUUID(entry.referral_link_id)
      const referralLink = referralLinksById.get(entry.referral_link_id)
      assertAvailable(referralLink)
      assert(
        referralLink.referral_program_id === item.topic_id,
        400,
        'Referral link does not match the selected topic',
      )
      assertNoDuplicateSelection('referral_link', entry.referral_link_id, seenSelections)
    }
  }
  // A concurrent save can pass the same comparison, even with no items. Only
  // the first writer of this version can commit its replacement.
  const { rows } = await query<LandingPage>(sql`/* recordLandingPageContentEdit */
    UPDATE user_landing_pages SET items_version = items_version + 1
    WHERE id = ${pageId} AND user_id = ${userId} AND items_version = ${snapshot.items_version}
    RETURNING id, user_id, title, subtitle, slug, is_default, created_at, updated_at
  `)
  const page = rows[0]
  if (!page) throw changedItemsError()
  const urls = await registerLandingPageLinkUrls(userId, links, query)
  const { groupMemberRows, itemRows } = buildLandingPageInsertRows(items, urls.idsByInput)
  await replaceLandingPageItemRows(query, pageId, itemRows, groupMemberRows)
  const result = await resolveLandingPageWithItems(page, {
    query,
    selections: { profileLinksById, reviewsById, referralLinksById },
  })
  await query.commit()
  await invalidate.urls(...urls.records.flatMap(url => [url.id, url.url]))
  await invalidate.users(userId)
  return result
}
