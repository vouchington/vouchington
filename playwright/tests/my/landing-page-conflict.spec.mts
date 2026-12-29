import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import {
  createTestLandingPage,
  createTestLandingPageLinkItem,
} from '../../../backend/test-helpers/entities/landing-pages.mts'
import { randomSuffix } from '@vouchington/playwright'

test.use({ allowErrorToasts: 'The stale editor reports a conflict or an entry removed elsewhere' })

test('an older editor keeps the new draft without republishing a removed link', async ({
  page,
  withMonitoredPage,
}) => {
  const user = await withCleanUser(page)
  const { slug, landingPageId } = await createTestLandingPage(user.id, 'Itinerary')
  await createTestLandingPageLinkItem(
    landingPageId,
    'Old flight',
    `https://example.com/flight-${randomSuffix()}`,
  )
  const path = `/my/landing-page/${slug}`
  await navigateTo(page, path)
  await withMonitoredPage(async stale => {
    await loginAsUser(stale, user.id)
    await navigateTo(stale, path)
    await expect(stale.getByText('Old flight')).toBeVisible()
    await page.getByTestId('draft-items-list-remove').click()
    await page.getByTestId('landing-page-add-link-label').fill('Current flight')
    await page
      .getByTestId('landing-page-add-link-url')
      .fill(`https://example.com/new-${randomSuffix()}`)
    await page.getByTestId('landing-page-add-item-button').click()
    await page.getByTestId('landing-page-save-content').click()
    await expect(page.getByText('Landing page content saved')).toBeVisible()
    await stale.getByTestId('landing-page-add-link-label').fill('Hotel')
    await stale
      .getByTestId('landing-page-add-link-url')
      .fill(`https://example.com/hotel-${randomSuffix()}`)
    await stale.getByTestId('landing-page-add-item-button').click()
    await stale.getByTestId('landing-page-save-content').click()
    await expect(
      stale.getByText(
        'This page changed elsewhere. Copy your edits and reload before saving again.',
      ),
    ).toBeVisible()
    await expect(stale.getByText('Hotel', { exact: true })).toBeVisible()
    await expect(stale.getByText('Unsaved changes')).toBeVisible()
  })
  await withMonitoredPage(async visitor => {
    await navigateTo(visitor, `/@${user.username}/${slug}`)
    await expect(visitor.getByTestId('landing-page-link')).toHaveText(['Current flight'])
  })
})

test.describe('removed landing page', () => {
  test.use({ locale: 'fr' })

  test('keeps the title with recovery guidance in French', async ({ page, withMonitoredPage }) => {
    const user = await withCleanUser(page)
    const { slug } = await createTestLandingPage(user.id, 'Voyages')
    const path = `/my/landing-page/${slug}`
    await navigateTo(page, path)
    await withMonitoredPage(async other => {
      await loginAsUser(other, user.id)
      await navigateTo(other, path)
      await other.getByTestId('page-forms-delete').click()
      await other.getByTestId('page-forms-delete-confirm').click()
      await expect(other.getByTestId('landing-pages-create-button')).toBeVisible()
    })
    const title = page.getByLabel('Titre', { exact: true })
    await title.fill('Vacances')
    await page.getByTestId('page-forms-save-page-details').click()
    await expect(
      page.getByText(
        'Cette entrée n’est plus disponible. Copiez vos modifications avant de recharger la page.',
      ),
    ).toBeVisible()
    await expect(title).toHaveValue('Vacances')
    await expect(title).toBeEnabled()
  })
})
