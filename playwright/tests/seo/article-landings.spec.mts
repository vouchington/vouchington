import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test.describe('Article landing pages', () => {
  test('leads from the articles list through the community and media pages', async ({ page }) => {
    await navigateTo(page, '/articles')

    await page.getByRole('link', { name: 'Voucha for community creators', exact: true }).click()
    await expect(page).toHaveURL('/explore/community-creators')
    await expect(
      page.getByRole('heading', { name: 'Voucha for community creators', level: 1 }),
    ).toBeVisible()

    await page.getByRole('link', { name: 'Voucha for curators', exact: true }).click()
    await expect(page).toHaveURL('/explore/curators')
    await expect(page.getByRole('heading', { name: 'Voucha for curators', level: 1 })).toBeVisible()

    await page.getByRole('link', { name: 'Voucha for lifelong learners', exact: true }).click()
    await expect(page).toHaveURL('/explore/lifelong-learners')
    await expect(
      page.getByRole('heading', { name: 'Voucha for lifelong learners', level: 1 }),
    ).toBeVisible()

    await page.getByRole('link', { name: 'Voucha for podcast listeners', exact: true }).click()
    await expect(page).toHaveURL('/explore/podcast-listeners')
    await expect(
      page.getByRole('heading', { name: 'Voucha for podcast listeners', level: 1 }),
    ).toBeVisible()
  })

  test('leads from the articles list through the product pages', async ({ page }) => {
    await navigateTo(page, '/articles')

    await page.getByRole('link', { name: 'Voucha for developers', exact: true }).click()
    await expect(page).toHaveURL('/explore/developers')
    await expect(
      page.getByRole('heading', { name: 'Voucha for developers', level: 1 }),
    ).toBeVisible()

    await page.getByRole('link', { name: 'Voucha for Hacker News readers', exact: true }).click()
    await expect(page).toHaveURL('/explore/hacker-news-readers')
    await expect(
      page.getByRole('heading', { name: 'Voucha for Hacker News readers', level: 1 }),
    ).toBeVisible()

    await page.getByRole('link', { name: 'Voucha vs Reddit', exact: true }).click()
    await expect(page).toHaveURL('/explore/voucha-vs-reddit')
    await expect(page.getByRole('heading', { name: 'Voucha vs Reddit', level: 1 })).toBeVisible()

    await page.getByRole('link', { name: 'Why Voucha', exact: true }).click()
    await expect(page).toHaveURL('/explore/why-voucha')
    await expect(page.getByRole('heading', { name: 'Why Voucha', level: 1 })).toBeVisible()

    await page.getByRole('link', { name: 'Your referral landing page', exact: true }).click()
    await expect(page).toHaveURL('/explore/referral-landing-page')
    await expect(
      page.getByRole('heading', { name: 'Your referral landing page', level: 1 }),
    ).toBeVisible()
  })

  test('leads from the articles list through the family and credit card pages', async ({
    page,
  }) => {
    await navigateTo(page, '/articles')

    await page.getByRole('link', { name: 'Voucha for families', exact: true }).click()
    await expect(page).toHaveURL('/explore/families')
    await expect(page.getByRole('heading', { name: 'Voucha for families', level: 1 })).toBeVisible()

    await page
      .getByRole('link', { name: 'How to choose your first rewards credit card', exact: true })
      .click()
    await expect(page).toHaveURL('/explore/first-rewards-credit-card')
    await expect(
      page.getByRole('heading', { name: 'How to choose your first rewards credit card', level: 1 }),
    ).toBeVisible()

    await page.getByRole('link', { name: 'The Chase 5/24 rule', exact: true }).click()
    await expect(page).toHaveURL('/explore/chase-5-24-rule')
    await expect(page.getByRole('heading', { name: 'The Chase 5/24 rule', level: 1 })).toBeVisible()

    await page.getByRole('link', { name: 'What is credit card churning?', exact: true }).click()
    await expect(page).toHaveURL('/explore/credit-card-churning')
    await expect(
      page.getByRole('heading', { name: 'What is credit card churning?', level: 1 }),
    ).toBeVisible()

    await page
      .getByRole('link', { name: 'Is a credit card annual fee worth it?', exact: true })
      .click()
    await expect(page).toHaveURL('/explore/credit-card-annual-fee')
    await expect(
      page.getByRole('heading', { name: 'Is a credit card annual fee worth it?', level: 1 }),
    ).toBeVisible()
  })
})
