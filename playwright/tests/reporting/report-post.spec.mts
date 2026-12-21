import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { selectNewSort } from '../../helpers/list-filters.mts'
import { createTestUser, insertTestPost } from '../../../backend/test-helpers/index.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'

let targetUserId = ''
let postSlug = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()

  const target = await createTestUser({ username: `rpt-post-target-${suffix}` })
  if (!target) throw new Error('Failed to create target user')
  targetUserId = target.id

  postSlug = `rpt-post-${suffix}`
  await insertTestPost({
    title: `Report post test post ${suffix}`,
    slug: postSlug,
    createdById: target.id,
    markdown: 'Post used for report post test.',
  })
})

test.describe('Report post — full flow', () => {
  test.use({ storageState: AUTH_STATE })

  test('report survives a bot challenge from the post menu', async ({ page }) => {
    const postId = await insertTestPost({
      title: 'Report challenge',
      slug: `challenge-${randomSuffix()}`,
      createdById: targetUserId,
      markdown: 'Report challenge',
    })
    await page.route(
      '**/api/v1/reports',
      route =>
        route.fulfill({
          status: 403,
          json: { code: 'BOT_CHALLENGE_REQUIRED', action: 'bot-challenge.mutation' },
        }),
      { times: 1 },
    )
    await navigateTo(page, `/discussion/${postId}`)
    const trigger = page.getByTestId('post-detail-overflow-trigger')
    await trigger.click()
    await page.getByTestId('report-menu-item').click()
    const dialog = page.getByTestId('report-dialog')
    await dialog.getByTestId('report-reason-vote-manipulation').click()
    const first = page.waitForResponse('**/api/v1/reports')
    const retry = page.waitForResponse(
      response => response.url().endsWith('/api/v1/reports') && response.status() === 201,
    )
    await dialog.getByTestId('report-submit').click()
    expect((await first).status()).toBe(403)
    await retry
    await expect(dialog.getByTestId('report-success-message')).toBeVisible()
  })

  test('Escape returns focus to the report menu button', async ({ page }) => {
    await navigateTo(page, `/discussion/${postSlug}`)
    const trigger = page.getByTestId('post-detail-overflow-trigger')
    await trigger.click()
    await page.getByTestId('report-menu-item').click()
    await expect(page.getByTestId('report-dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  test('signed-in non-owner can report a post via the kebab menu using vote_manipulation reason', async ({
    page,
  }) => {
    await navigateTo(page, '/discussions')
    await selectNewSort(page)

    const seededCard = page
      .getByTestId('post-card-root')
      .and(page.locator(`[data-post-slug="${postSlug}"]`))
      .first()

    const kebabButton = seededCard.getByTestId('post-card-report-button')
    await expect(kebabButton).toBeVisible()
    await kebabButton.click()

    const reportMenuItem = page.getByTestId('report-menu-item')
    await expect(reportMenuItem).toBeVisible()
    await reportMenuItem.click()

    const dialog = page.getByTestId('report-dialog')
    await expect(dialog).toBeVisible()

    const voteManipulationRadio = dialog.getByTestId('report-reason-vote-manipulation')
    await expect(voteManipulationRadio).toBeVisible()
    await voteManipulationRadio.click()

    const submitButton = dialog.getByTestId('report-submit')
    await expect(submitButton).toBeEnabled()
    await submitButton.click()

    await expect(dialog.getByTestId('report-success-message')).toBeVisible()
  })
})

test.describe('Report post — self-report guard', () => {
  test('post author does not see report button on their own post card', async ({ page }) => {
    await loginAsUser(page, targetUserId)
    await navigateTo(page, '/discussions')
    await selectNewSort(page)

    const seededCard = page
      .getByTestId('post-card-root')
      .and(page.locator(`[data-post-slug="${postSlug}"]`))
      .first()

    await expect(seededCard).toBeVisible()
    await expect(seededCard.getByTestId('post-card-report-button')).toBeHidden()
  })
})
