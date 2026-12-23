import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { createSiteModeratorUser, loginWithoutSecondFactor } from '../../helpers/auth.mts'
import { softDeleteUser } from '../../../backend/test-helpers/index.mts'

test('a moderator without a second factor is told how to get their staff tools', async ({
  page,
}) => {
  await using cleanup = new AsyncDisposableStack()
  const moderator = await createSiteModeratorUser()
  cleanup.defer(() => softDeleteUser(moderator.id))
  await loginWithoutSecondFactor(page, moderator.id)

  // The staff URL itself is under test: the app turns this session away from it.
  await navigateTo(page, '/posts/review-queue')
  // The app sends it to the home page, which forwards a signed-in member to the news feed.
  await expect(page).toHaveURL('/feed/news')
  await expect(page.getByTestId('staff-mfa-banner')).toBeVisible()

  await page.getByTestId('staff-mfa-banner-link').click()
  await expect(page).toHaveURL('/my/identity')
})
