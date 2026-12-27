import { randomSuffix } from '@vouchington/playwright'
import { createSiteModeratorUser, loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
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
  await page.getByRole('link', { name: 'Claim this topic' }).click()
  await expect(page).toHaveURL(`/topic-claims/${slug}`)
  await page.getByLabel('Your role').fill('Owner')
  await page.getByTestId('claim-submit').click()
  await page.getByTestId('evidence-textarea').fill(evidence)
  await page.getByTestId('domain-tabs-submit-for-review').click()
  await expect(page.getByRole('heading', { name: 'Pending review' })).toBeVisible()
  await expect(page.getByText(evidence)).toBeVisible()

  await withMonitoredPage(async staff => {
    const moderator = await createSiteModeratorUser()
    await loginAsUser(staff, moderator.id)
    await navigateTo(staff, '/admin/topic-claims')
    const row = staff.getByTestId('topic-claim-review').filter({ hasText: evidence })
    await row.getByTestId('claim-approve').click()
    await expect(row).toHaveCount(0)
    await reloadPage(page)
    await expect(page.getByRole('heading', { name: 'Verified' })).toBeVisible()
    await staff.getByRole('link', { name: 'Verified', exact: true }).click()
    await row.getByRole('textbox').fill(reason)
    await row.getByTestId('claim-revoke').click()
    await expect(row).toHaveCount(0)
  })
  await page.getByTestId('inbox-open-button').click()
  await page.getByTestId('inbox-view-all-button').click()
  await page.getByText('Your topic claim was revoked', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Revoked' })).toBeVisible()
  await expect(page.getByText(reason)).toBeVisible()
  await expect(page.getByTestId('claim-submit')).toBeVisible()
})
