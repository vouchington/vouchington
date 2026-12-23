import type { Page } from '@playwright/test'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

async function expectLandingHeading(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
}

test.describe('Article landing pages', () => {
  test('audience pages open for signed-out visitors', async ({ page }) => {
    await navigateTo(page, '/explore/community-creators')
    await expect(page).toHaveURL('/explore/community-creators')
    await expectLandingHeading(page, 'Voucha for community creators')
    await navigateTo(page, '/explore/curators')
    await expect(page).toHaveURL('/explore/curators')
    await expectLandingHeading(page, 'Voucha for curators')
    await navigateTo(page, '/explore/families')
    await expect(page).toHaveURL('/explore/families')
    await expectLandingHeading(page, 'Voucha for families')
    await navigateTo(page, '/explore/lifelong-learners')
    await expect(page).toHaveURL('/explore/lifelong-learners')
    await expectLandingHeading(page, 'Voucha for lifelong learners')
    await navigateTo(page, '/explore/podcast-listeners')
    await expect(page).toHaveURL('/explore/podcast-listeners')
    await expectLandingHeading(page, 'Voucha for podcast listeners')
    await navigateTo(page, '/explore/developers')
    await expect(page).toHaveURL('/explore/developers')
    await expectLandingHeading(page, 'Voucha for developers')
    await navigateTo(page, '/explore/hacker-news-readers')
    await expect(page).toHaveURL('/explore/hacker-news-readers')
    await expectLandingHeading(page, 'Voucha for Hacker News readers')
  })

  test('product pages open for signed-out visitors', async ({ page }) => {
    await navigateTo(page, '/explore/why-voucha')
    await expect(page).toHaveURL('/explore/why-voucha')
    await expectLandingHeading(page, 'Why Voucha')
    await navigateTo(page, '/explore/voucha-vs-reddit')
    await expect(page).toHaveURL('/explore/voucha-vs-reddit')
    await expectLandingHeading(page, 'Voucha vs Reddit')
    await navigateTo(page, '/explore/referral-landing-page')
    await expect(page).toHaveURL('/explore/referral-landing-page')
    await expectLandingHeading(page, 'Your referral landing page')
  })

  test('credit card pages open for signed-out visitors', async ({ page }) => {
    await navigateTo(page, '/explore/credit-card-churning')
    await expect(page).toHaveURL('/explore/credit-card-churning')
    await expectLandingHeading(page, 'What is credit card churning?')
    await navigateTo(page, '/explore/chase-5-24-rule')
    await expect(page).toHaveURL('/explore/chase-5-24-rule')
    await expectLandingHeading(page, 'The Chase 5/24 rule')
    await navigateTo(page, '/explore/first-rewards-credit-card')
    await expect(page).toHaveURL('/explore/first-rewards-credit-card')
    await expectLandingHeading(page, 'How to choose your first rewards credit card')
    await navigateTo(page, '/explore/credit-card-annual-fee')
    await expect(page).toHaveURL('/explore/credit-card-annual-fee')
    await expectLandingHeading(page, 'Is a credit card annual fee worth it?')
  })

  test('opens a landing page from the articles list', async ({ page }) => {
    await navigateTo(page, '/articles')
    await page.getByRole('link', { name: 'Why Voucha' }).click()

    await expect(page).toHaveURL('/explore/why-voucha')
    await expectLandingHeading(page, 'Why Voucha')
  })
})
