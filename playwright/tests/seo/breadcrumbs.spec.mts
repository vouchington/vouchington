import { navigateTo } from 'vouchington-tooling/playwright'
import { expect, test } from '../../helpers/test.mts'

test.describe('Breadcrumb navigation', () => {
  test('topic list breadcrumbs navigate to Topics and Home', async ({ page }) => {
    await navigateTo(page, '/cards')

    const nav = page.getByTestId('breadcrumb-nav')
    await expect(nav).toBeVisible()
    await expect(page.getByTestId('breadcrumb-link-home')).toContainText('Home')

    const topicsLink = page.getByTestId('breadcrumb-link-topics')
    await expect(topicsLink).toContainText('Topics')
    await topicsLink.click()

    await expect(page).toHaveURL('/topics')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Topics')

    await page.getByTestId('breadcrumb-link-home').click()
    await expect(page).toHaveURL('/')
    await expect(page.getByTestId('landing-hero-heading')).toBeVisible()
  })
})
