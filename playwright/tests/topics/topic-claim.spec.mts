import { randomSuffix } from '@vouchington/playwright'
import { createSiteModeratorUser, loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage, waitForHydrated } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { insertTestTopic } from '../../../backend/test-helpers/index.mts'

test('a claimant follows a topic action through staff verification and revocation', async ({
  page,
  withMonitoredPage,
}) => {
  const claimant = await withCleanUser(page)
  const suffix = randomSuffix()
  const slug = `claim-flow-${suffix}`
  const evidence = `Company registry entry ${suffix}`
  const reason = `The company changed owners ${suffix}`
  await insertTestTopic({ name: `Claim flow ${suffix}`, slug, createdById: claimant.id })
  await navigateTo(page, `/topic/${slug}/posts`)
  const claimLink = page.getByRole('link', { name: 'Claim this topic' })
  await expect(claimLink).toBeEnabled()
  await claimLink.click()
  await expect(page).toHaveURL(`/topic-claims/${slug}`)
  await page.getByLabel('Your role').pressSequentially('Owner')
  await page.getByTestId('claim-submit').click()
  await page.getByTestId('evidence-textarea').pressSequentially(evidence)
  await page.getByTestId('domain-tabs-submit-for-review').click()
  await expect(page.getByRole('heading', { name: 'Pending review' })).toBeVisible()
  await expect(page.getByText(evidence)).toBeVisible()
  await expect(page.getByText(evidence)).toHaveAttribute('lang', '')
  await expect(page.getByText(evidence)).toHaveAttribute('dir', 'auto')

  await withMonitoredPage(async staff => {
    const moderator = await createSiteModeratorUser()
    await loginAsUser(staff, moderator.id)
    await navigateTo(staff, '/admin/topic-claims')
    const row = staff.getByTestId('topic-claim-review').filter({ hasText: evidence })
    const focused = staff
      .getByTestId('admin-topic-claims')
      .locator('[data-focus-row]:focus, [data-focus-fallback]:focus')
    await row.getByTestId('claim-approve').press('Enter')
    await expect(row).toHaveCount(0)
    await expect(focused).toHaveCount(1)
    await reloadPage(page)
    await expect(page.getByRole('heading', { name: 'Verified' })).toBeVisible()
    const verifiedTab = staff.getByTestId('admin-topic-claims-tab-verified')
    await verifiedTab.click()
    await expect(verifiedTab).toHaveAttribute('aria-current', 'page')
    await row.getByRole('textbox').pressSequentially(reason)
    await row.getByTestId('claim-revoke').press('Enter')
    await expect(row).toHaveCount(0)
    await expect(focused).toHaveCount(1)
    const pendingTab = staff.getByTestId('admin-topic-claims-tab-pending')
    await pendingTab.click()
    await expect(pendingTab).toHaveAttribute('aria-current', 'page')
  })
  await page.getByTestId('inbox-open-button').click()
  await page.getByTestId('inbox-view-all-button').click()
  await page.getByText('Your topic claim was revoked', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Revoked' })).toBeVisible()
  await expect(page.getByText(reason)).toBeVisible()
  await expect(page.getByText(reason)).toHaveAttribute('lang', '')
  await expect(page.getByText(reason)).toHaveAttribute('dir', 'auto')
  await expect(page.getByTestId('claim-submit')).toBeVisible()
  await waitForHydrated(page)
  await page.getByLabel('Your role').pressSequentially('New owner')
  await expect(page.getByTestId('claim-submit')).toBeEnabled()
  await page.getByTestId('claim-submit').press('Enter')
  await expect(page.getByTestId('domain-verification-panel')).toBeFocused()
})
