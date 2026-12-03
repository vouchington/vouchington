import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { expect, test, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import {
  createTestUser,
  insertTestPost,
  suspendTestUser,
} from '../../../backend/test-helpers/index.mts'
import { loginAsMfaUser, loginAsUser } from '../../helpers/auth.mts'
import { openRadixDropdown, randomSuffix } from 'vouchington-tooling/playwright'

let suspendedUserId = ''
let authorUserId = ''
let rejectedPostTitle = ''
let rejectedPostSlug = ''
let adminUserId = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suspendedUserSuffix = randomSuffix()
  const user = await createTestUser({ username: `suspended-user-${suspendedUserSuffix}` })
  if (!user) throw new Error('Failed to create suspended test user')
  suspendedUserId = user.id

  await suspendTestUser(user.id, 'Violation of community guidelines — playwright test.')

  const removedPostSuffix = randomSuffix()
  const author = await createTestUser({ username: `removed-post-author-${removedPostSuffix}` })
  if (!author) throw new Error('Failed to create post author test user')
  authorUserId = author.id

  rejectedPostTitle = `Removed post ${removedPostSuffix}`
  rejectedPostSlug = `removed-post-${removedPostSuffix}`
  await insertTestPost({
    title: rejectedPostTitle,
    slug: rejectedPostSlug,
    createdById: author.id,
    markdown: 'This is a post that was removed by a moderator.',
    postType: 'discussion',
    clearanceStatus: 'rejected',
  })

  const adminSuffix = randomSuffix()
  const admin = await createTestUser({
    username: `staff-reviewer-${adminSuffix}`,
    administrator: true,
  })
  if (!admin) throw new Error('Failed to create admin test user')
  adminUserId = admin.id
})

test.describe('Moderation notices', () => {
  test('suspended user sees suspension banner on /discussions, clicks Learn more to /my/account-status, and opens appeal dialog', async ({
    page,
  }) => {
    await loginAsUser(page, suspendedUserId)
    await navigateTo(page, '/discussions')

    const banner = page.getByTestId('suspension-banner')
    await expect(banner).toBeVisible()
    await expect(banner).toContainText('suspended')

    await banner.getByRole('link', { name: 'Learn more' }).click()

    await expect(page).toHaveURL('/my/account-status')
    const accountStatusPage = page.getByTestId('my-account-status-page')
    await expect(accountStatusPage).toBeVisible()
    await expect(accountStatusPage).toContainText('suspended')

    await page.getByTestId('appeal-dialog-trigger').click()
    await expect(page.getByTestId('appeal-form')).toBeVisible()
  })

  test('author sorts /discussions by New, sees content-removed notice, clicks View appeals to /my/appeals, and checks good standing on /my/account-status', async ({
    page,
  }) => {
    await loginAsUser(page, authorUserId)
    await navigateTo(page, '/discussions')

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await waitForBelowFoldHydration(page)

    const sortTrigger = page.getByRole('combobox', { name: 'Sort list' })
    await expect(sortTrigger).toBeVisible()
    await openRadixDropdown(sortTrigger)
    const newOption = page.getByRole('option', { name: 'New', exact: true })
    await expect(newOption).toBeAttached()
    await newOption.click()
    await expect(page).toHaveURL(/[?&]sort=new(?:&|$)/)

    const seededCard = page
      .getByTestId('post-card-root')
      .filter({ hasText: rejectedPostTitle })
      .first()
    const notice = seededCard.getByTestId('content-removed-notice')
    await expect(notice).toBeVisible()
    await expect(notice).toContainText('removed by a moderator')

    await notice.getByRole('link', { name: 'View appeals' }).click()

    await expect(page).toHaveURL('/my/appeals')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    await page.getByTestId('settings-nav-moderation-tab').click()
    await page.getByTestId('settings-nav-dropdown-account-status').click()

    await expect(page).toHaveURL('/my/account-status')
    const accountStatusPage = page.getByTestId('my-account-status-page')
    await expect(accountStatusPage).toBeVisible()
    await expect(accountStatusPage).toContainText('good standing')
  })

  test('staff reviewer sorts /discussions by New, sees Under review badge on rejected post card, and clicks into post detail', async ({
    page,
  }) => {
    await loginAsMfaUser(page, adminUserId)
    await navigateTo(page, '/discussions')

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await waitForBelowFoldHydration(page)

    const sortTrigger = page.getByRole('combobox', { name: 'Sort list' })
    await expect(sortTrigger).toBeVisible()
    await openRadixDropdown(sortTrigger)
    const newOption = page.getByRole('option', { name: 'New', exact: true })
    await expect(newOption).toBeAttached()
    await newOption.click()
    await expect(page).toHaveURL(/[?&]sort=new(?:&|$)/)

    const seededCard = page
      .getByTestId('post-card-root')
      .filter({ hasText: rejectedPostTitle })
      .first()
    const cardBadge = seededCard.getByTestId('post-card-review-badge')
    await expect(cardBadge).toBeVisible()
    await expect(cardBadge).toContainText('Under review')

    await seededCard.getByRole('link', { name: rejectedPostTitle }).click()

    await expect(page).toHaveURL(`/discussion/${rejectedPostSlug}`)
    const detailBadge = page.getByTestId('post-detail-review-badge')
    await expect(detailBadge).toBeVisible()
    await expect(detailBadge).toContainText('Under review')
  })
})
