import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test.describe('Explore pages', () => {
  test('leads from the explore index through the product and media pages', async ({ page }) => {
    await navigateTo(page, '/explore')
    const main = page.getByRole('main')

    await main.getByRole('link', { name: 'Why Vouchington', exact: true }).click()
    await expect(page).toHaveURL('/explore/vouchington')
    await expect(main.getByRole('heading', { name: 'Why Vouchington', level: 1 })).toBeVisible()

    await main.getByRole('link', { name: 'Communities', exact: true }).click()
    await expect(page).toHaveURL('/explore/communities')
    await expect(main.getByRole('heading', { name: 'Communities', level: 1 })).toBeVisible()

    await main.getByRole('link', { name: 'Podcasts', exact: true }).click()
    await expect(page).toHaveURL('/explore/podcasts')
    await expect(main.getByRole('heading', { name: 'Podcasts', level: 1 })).toBeVisible()

    await main.getByRole('link', { name: 'Learning', exact: true }).click()
    await expect(page).toHaveURL('/explore/learning')
    await expect(main.getByRole('heading', { name: 'Learning', level: 1 })).toBeVisible()
  })

  test('leads from the explore index through the technology pages', async ({ page }) => {
    await navigateTo(page, '/explore')
    const main = page.getByRole('main')

    await main.getByRole('link', { name: 'AI tools', exact: true }).click()
    await expect(page).toHaveURL('/explore/ai')
    await expect(main.getByRole('heading', { name: 'AI tools', level: 1 })).toBeVisible()

    await main.getByRole('link', { name: 'Software engineering', exact: true }).click()
    await expect(page).toHaveURL('/explore/software-engineering')
    await expect(
      main.getByRole('heading', { name: 'Software engineering', level: 1 }),
    ).toBeVisible()
  })

  test('leads from the explore index through the referral pages', async ({ page }) => {
    await navigateTo(page, '/explore')
    const main = page.getByRole('main')

    await main.getByRole('link', { name: 'Referral links', exact: true }).click()
    await expect(page).toHaveURL('/explore/referral-links')
    await expect(main.getByRole('heading', { name: 'Referral links', level: 1 })).toBeVisible()
  })

  test('leads from the explore index through the family and credit card pages', async ({
    page,
  }) => {
    await navigateTo(page, '/explore')
    const main = page.getByRole('main')

    await main.getByRole('link', { name: 'Home and family', exact: true }).click()
    await expect(page).toHaveURL('/explore/home-and-family')
    await expect(main.getByRole('heading', { name: 'Home and family', level: 1 })).toBeVisible()

    await main
      .getByRole('link', { name: 'How to choose your first rewards credit card', exact: true })
      .click()
    await expect(page).toHaveURL('/explore/first-rewards-credit-card')
    await expect(
      main.getByRole('heading', { name: 'How to choose your first rewards credit card', level: 1 }),
    ).toBeVisible()

    await main.getByRole('link', { name: 'The Chase 5/24 rule', exact: true }).click()
    await expect(page).toHaveURL('/explore/chase-5-24-rule')
    await expect(main.getByRole('heading', { name: 'The Chase 5/24 rule', level: 1 })).toBeVisible()

    await main.getByRole('link', { name: 'What is credit card churning?', exact: true }).click()
    await expect(page).toHaveURL('/explore/credit-card-churning')
    await expect(
      main.getByRole('heading', { name: 'What is credit card churning?', level: 1 }),
    ).toBeVisible()

    await main
      .getByRole('link', { name: 'Is a credit card annual fee worth it?', exact: true })
      .click()
    await expect(page).toHaveURL('/explore/credit-card-annual-fee')
    await expect(
      main.getByRole('heading', { name: 'Is a credit card annual fee worth it?', level: 1 }),
    ).toBeVisible()
  })
})
