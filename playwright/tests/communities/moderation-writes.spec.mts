import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityApplication,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { expect, test, type Page } from '../../helpers/test.mts'

async function ownedCommunity(page: Page, visibility: 'public' | 'private') {
  const owner = await withCleanUser(page)
  const community = await insertTestCommunity({ createdById: owner.id, visibility })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  return { owner, community }
}

async function pauseWrite(page: Page, endpoint: string) {
  const release = Promise.withResolvers<void>()
  await page.route(
    endpoint,
    async route => {
      await release.promise
      await route.continue()
    },
    { times: 1 },
  )
  return release.resolve
}

test('a second approval cannot unlock a pending application', async ({ page }) => {
  const { community } = await ownedCommunity(page, 'private')
  const applicants = await Promise.all([createTestUser(), createTestUser()])
  for (const applicant of applicants) {
    await insertTestCommunityApplication({ communityId: community.id, userId: applicant.id })
  }
  await navigateTo(page, `/communities/${community.slug}/settings/applications`)
  const approve = page.getByTestId('application-review-approve')
  await expect(approve).toHaveCount(2)
  const endpoint = `**/api/v1/communities/${community.slug}/applications/*`
  const release = await pauseWrite(page, endpoint)
  try {
    const pending = page.waitForRequest(endpoint)
    await approve.first().click()
    await pending
    await approve.last().click()
    await expect(approve).toHaveCount(1)
    await expect(approve).toBeDisabled()
    await expect(page.getByTestId('application-review-reject')).toBeDisabled()
  } finally {
    release()
  }
  await expect(approve).toHaveCount(0)
  await reloadPage(page)
  await expect(page.getByText('Approved', { exact: true })).toHaveCount(2)
})

test('changing roles keeps conflicting member actions disabled until that row settles', async ({
  page,
}) => {
  const { community } = await ownedCommunity(page, 'public')
  const first = await createTestUser()
  const second = await createTestUser()
  for (const member of [first, second]) {
    await insertTestCommunityMember({
      communityId: community.id,
      userId: member.id,
      role: 'member',
    })
  }
  await navigateTo(page, `/communities/${community.slug}/members`)
  const row = page.locator(`[data-community-member-id="${first.id}"]`)
  const other = page.locator(`[data-community-member-id="${second.id}"]`)
  const endpoint = `**/api/v1/communities/${community.slug}/members/${first.id}`
  const release = await pauseWrite(page, endpoint)
  try {
    const pending = page.waitForRequest(endpoint)
    await row.getByTestId('community-member-row-make-moderator').click()
    await pending
    await other.getByTestId('community-member-row-make-moderator').click()
    await expect(other.getByTestId('community-member-row-remove-moderator')).toBeEnabled()
    await expect(row.getByTestId('community-member-row-make-moderator')).toBeDisabled()
    await expect(row.getByTestId('community-member-row-remove')).toBeDisabled()
    await expect(row.getByTestId('community-ban-button')).toBeDisabled()
  } finally {
    release()
  }
  await expect(row.getByTestId('community-member-row-remove-moderator')).toBeEnabled()
  await reloadPage(page)
  await expect(page.getByTestId('community-member-row-remove-moderator')).toHaveCount(2)
})

test('saving allowed post types follows a rename in another session', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, community } = await ownedCommunity(page, 'public')
  const path = `/communities/${community.slug}/settings`
  const newSlug = `renamed-${randomSuffix()}`
  const renamedPath = `/communities/${newSlug}/settings`
  await navigateTo(page, `${path}/moderation`)
  const reviews = page.getByRole('checkbox', { name: 'Allow reviews', exact: true })
  await reviews.check()
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    await navigateTo(other, path)
    await other.getByTestId('community-settings-slug-input').fill(newSlug)
    await other.getByTestId('community-settings-save-button').click()
    await expect(other).toHaveURL(renamedPath)
  })
  await page.getByTestId('community-post-type-settings-form-save-post-types').click()
  await expect(page).toHaveURL(`${renamedPath}/moderation`)
  await expect(reviews).toBeChecked()
  await reloadPage(page)
  await expect(page).toHaveURL(`${renamedPath}/moderation`)
  await expect(reviews).toBeChecked()
})

test('cancelling either of two rejection drafts returns focus to that application', async ({
  page,
}) => {
  const { community } = await ownedCommunity(page, 'private')
  for (const applicant of [await createTestUser(), await createTestUser()]) {
    await insertTestCommunityApplication({ communityId: community.id, userId: applicant.id })
  }
  await navigateTo(page, `/communities/${community.slug}/settings/applications`)
  const rows = page.locator('[data-focus-row]')
  await expect(rows).toHaveCount(2)
  const older = rows.first()
  const newer = rows.last()
  for (const row of [older, newer]) {
    await row.getByTestId('application-review-reject').press('Enter')
    await expect(row.getByRole('textbox')).toBeFocused()
  }
  await older.getByTestId('application-review-cancel').press('Enter')
  await expect(older.getByTestId('application-review-reject')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(older.getByRole('textbox')).toBeFocused()
  await older.getByTestId('application-review-cancel').press('Enter')
  await expect(older.getByTestId('application-review-reject')).toBeFocused()
  await expect(newer.getByRole('textbox')).toBeVisible()
})
