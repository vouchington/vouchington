import { test, expect, type Page } from '../../helpers/test.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { createSiteModeratorUser, loginAsUser } from '../../helpers/auth.mts'
import { seedPendingReviewDispute } from '../../helpers/seed-review-dispute.mts'

async function openDispute(page: Page, title: string) {
  const moderator = await createSiteModeratorUser()
  await loginAsUser(page, moderator.id)
  await navigateTo(page, '/disputes')
  await page
    .getByTestId('dispute-row')
    .filter({ hasText: title })
    .getByTestId('dispute-open')
    .click()
  return page.getByTestId('dispute-public-response')
}

async function pauseApproval(page: Page, path: string, whilePending: () => Promise<void>) {
  const release = Promise.withResolvers<void>()
  await page.route(
    path,
    async route => {
      await release.promise
      await route.continue()
    },
    { times: 1 },
  )
  const pending = page.waitForRequest(path)
  try {
    await page.getByTestId('dispute-approve').click()
    await pending
    await whilePending()
  } finally {
    release.resolve()
  }
}

test.use({
  allowErrorToasts: 'A stale moderator receives a conflict before reviewing the latest response.',
})

test('a changed dispute response needs fresh review and the first approval stands', async ({
  page,
  withMonitoredPage,
}) => {
  const { disputeId, disputedReviewTitle } = await seedPendingReviewDispute()
  const path = `**/api/v1/disputes/${disputeId}/approval`
  const original = 'We found no issue with this review.'
  const replacement = 'We found an issue with this review.'
  await withMonitoredPage(async other => {
    const [field, changed] = await Promise.all([
      openDispute(page, disputedReviewTitle),
      openDispute(other, disputedReviewTitle),
    ])
    await Promise.all([field.fill(original), changed.fill(replacement)])
    const stale = page.waitForResponse(path)
    await pauseApproval(page, path, async () => {
      await other.getByTestId('dispute-approve').click()
      await expect(other.getByTestId('dispute-send')).toBeEnabled()
    })
    expect((await stale).status()).toBe(409)
    await expect(field).toHaveValue(replacement)
    await expect(page.getByTestId('dispute-approve')).toBeDisabled()
    await expect(page.getByTestId('dispute-send')).toBeEnabled()
  })
})
