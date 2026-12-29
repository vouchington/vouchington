import { beginTransaction, write } from '@data-stores/psql'
import { waitForBlockedTestWriters } from '../postgres-lock-wait.mts'
import sql from 'sql-template-strings'
import { v7 } from 'uuid'
import { insertTestUrlDirect } from './urls.mts'

/** A competing update holds back both editors after they read the initial list. */
export async function raceLandingPageReplacements<T>(
  pageId: string,
  first: () => Promise<T>,
  second: () => Promise<T>,
) {
  await using holder = await beginTransaction()
  await holder(sql`/* raceLandingPageReplacements */
    UPDATE user_landing_pages SET title = 'Concurrent title edit' WHERE id = ${pageId}
  `)
  const results = Promise.allSettled([first(), second()])
  try {
    await waitForBlockedTestWriters(holder, 'recordLandingPageContentEdit', 2)
  } finally {
    await holder.commit()
    await results
  }
  return await results
}

export async function createTestLandingPage(
  userId: string,
  label: string,
): Promise<{ landingPageId: string; slug: string }> {
  const slug = `test-lp-${v7()}`
  const { rows } = await write(
    sql`/* createTestLandingPage */
    INSERT INTO user_landing_pages (user_id, title, slug, is_default)
    VALUES (${userId}, ${label}, ${slug}, FALSE)
    RETURNING id
  `,
  )
  return { landingPageId: rows[0]!.id as string, slug }
}

export async function createTestLandingPageLinkItem(
  landingPageId: string,
  label: string,
  url: string,
): Promise<{ landingPageItemId: string }> {
  const urlRecord = await insertTestUrlDirect(null, url)
  if (!urlRecord) throw new Error(`Failed to create test landing page URL: ${url}`)
  const { rows } = await write(
    sql`/* createTestLandingPageLinkItem */
    INSERT INTO user_landing_page_items (landing_page_id, item_type, link_label, url_id)
    VALUES (${landingPageId}, 'link', ${label}, ${urlRecord.id})
    RETURNING id
  `,
  )
  return { landingPageItemId: rows[0]!.id as string }
}

export async function createTestLandingPageReviewItem(
  landingPageId: string,
  reviewId: string,
): Promise<void> {
  await write(
    sql`/* createTestLandingPageReviewItem */
    INSERT INTO user_landing_page_items (landing_page_id, item_type, review_post_id)
    VALUES (${landingPageId}, 'review', ${reviewId})
  `,
  )
}

export async function createTestLandingPageGroupedReviewItem(
  landingPageId: string,
  topicId: string,
  reviewId: string,
): Promise<void> {
  const { rows } = await write<{ id: string }>(
    sql`/* createTestLandingPageGroupedReviewItem:item */
    INSERT INTO user_landing_page_items (landing_page_id, item_type, topic_id)
    VALUES (${landingPageId}, 'topic_group', ${topicId})
    RETURNING id
  `,
  )
  await write(
    sql`/* createTestLandingPageGroupedReviewItem:member */
    INSERT INTO user_landing_page_group_members (landing_page_item_id, member_type, review_post_id)
    VALUES (${rows[0]!.id}, 'review', ${reviewId})
  `,
  )
}

/** Groups the link under any topic, so a test can remove the link's program and keep the group's. */
export async function createTestLandingPageGroupedReferralItem(
  landingPageId: string,
  topicId: string,
  referralLinkId: string,
): Promise<void> {
  const { rows } = await write<{ id: string }>(
    sql`/* createTestLandingPageGroupedReferralItem:item */
    INSERT INTO user_landing_page_items (landing_page_id, item_type, topic_id)
    VALUES (${landingPageId}, 'topic_group', ${topicId})
    RETURNING id
  `,
  )
  await write(
    sql`/* createTestLandingPageGroupedReferralItem:member */
    INSERT INTO user_landing_page_group_members (landing_page_item_id, member_type, referral_link_id)
    VALUES (${rows[0]!.id}, 'referral_link', ${referralLinkId})
  `,
  )
}

export async function createTestLandingPageProfileLinkItem(
  userId: string,
  landingPageId: string,
  requestedProfileLinkId?: string,
): Promise<{ profileLinkId: string; landingPageItemId: string }> {
  const { rows: linkRows } = await write(
    sql`/* createTestLandingPageProfileLinkItem:profileLink */
    INSERT INTO user_profile_links (id, user_id, link_type, name)
    VALUES (COALESCE(${requestedProfileLinkId ?? null}::uuid, uuidv7()), ${userId}, 'url', ${'Test Profile Link'})
    RETURNING id
  `,
  )
  const profileLinkId = linkRows[0]!.id as string

  const { rows: itemRows } = await write(
    sql`/* createTestLandingPageProfileLinkItem:item */
    INSERT INTO user_landing_page_items (landing_page_id, item_type, profile_link_id)
    VALUES (${landingPageId}, 'profile_link', ${profileLinkId})
    RETURNING id
  `,
  )
  return { profileLinkId, landingPageItemId: itemRows[0]!.id as string }
}

export async function createTestReferralProgramLink(input: {
  userId: string
  referralProgramId: string
  url: string
  label: string
}): Promise<string> {
  const urlRecord = await insertTestUrlDirect(input.userId, input.url)
  if (!urlRecord) {
    throw new Error(`Failed to create URL for referral program link: ${input.url}`)
  }

  const { rows } = await write(
    sql`/* createTestReferralProgramLink */
    INSERT INTO user_referral_program_links (
      user_id,
      referral_program_topic_id,
      url_id,
      label,
      activated_at,
      created_via
    )
    VALUES (
      ${input.userId},
      ${input.referralProgramId},
      ${urlRecord.id},
      ${input.label},
      CURRENT_TIMESTAMP,
      'system'
    )
    RETURNING id
  `,
  )

  return rows[0]!.id as string
}
