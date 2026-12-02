import { expect, test } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

test.describe('Compare topics', () => {
  test('compares two seeded card topics and clicks through to topic detail', async ({ page }) => {
    await navigateTo(page, '/compare/american-express-gold-vs-chase-sapphire-preferred')

    const heading = page.getByRole('heading', { level: 1 })
    await expect(heading).toContainText('American Express Gold')
    await expect(heading).toContainText('Chase Sapphire Preferred')

    await heading.getByRole('link', { name: 'Chase Sapphire Preferred' }).click()

    await expect(page).toHaveURL(/\/card\/chase-sapphire-preferred/)
    const detailHeader = page.getByTestId('topic-detail-header')
    await expect(detailHeader).toBeVisible()
    await expect(detailHeader.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('canonicalizes non-canonical slug pair and navigates to reviews', async ({ page }) => {
    await navigateTo(page, '/compare/chase-sapphire-preferred-vs-american-express-gold')

    await expect(page).toHaveURL('/compare/american-express-gold-vs-chase-sapphire-preferred')

    await page
      .getByTestId('page-content-wrapper')
      .getByRole('link', { name: /Reviews/i })
      .first()
      .click()

    await expect(page).toHaveURL(
      /\/card\/(american-express-gold|chase-sapphire-preferred)\/reviews$/,
    )
    await expect(
      page.getByTestId('topic-detail-header').getByRole('heading', { level: 1 }),
    ).toBeVisible()
  })
})
