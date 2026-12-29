import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import {
  createTestLandingPage,
  createTestLandingPageLinkItem,
  createTestLandingPageReviewItem,
} from '../../../backend/test-helpers/entities/landing-pages.mts'
import { insertTestReview } from '../../../backend/test-helpers/entities/topics.mts'
import { setTestPostClearanceStatus } from '../../../backend/test-helpers/entities/post-clearance.mts'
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
    const remove = page.getByTestId('draft-items-list-remove')
    await expect(remove).toBeEnabled()
    await remove.click()
    await page.getByTestId('landing-page-add-link-label').pressSequentially('Current flight')
    await page
      .getByTestId('landing-page-add-link-url')
      .pressSequentially(`https://example.com/new-${randomSuffix()}`)
    await page.getByTestId('landing-page-add-item-button').click()
    await page.getByTestId('landing-page-save-content').click()
    await expect(page.getByText('Landing page content saved')).toBeVisible()
    const label = stale.getByTestId('landing-page-add-link-label')
    await expect(label).toBeEnabled()
    await label.pressSequentially('Hotel')
    await stale
      .getByTestId('landing-page-add-link-url')
      .pressSequentially(`https://example.com/hotel-${randomSuffix()}`)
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

test('keeps the draft with recovery guidance if a saved review becomes unavailable', async ({
  page,
}) => {
  const user = await withCleanUser(page)
  const { slug, landingPageId } = await createTestLandingPage(user.id, 'Notes')
  const review = await insertTestReview({
    userId: user.id,
    title: 'Alpine notes',
    topicRatings: [],
  })
  await createTestLandingPageReviewItem(landingPageId, review)
  await navigateTo(page, `/my/landing-page/${slug}`)
  await expect(page.getByText('Alpine notes', { exact: true })).toBeVisible()
  await setTestPostClearanceStatus(review, 'pending', user.id)
  const label = page.getByTestId('landing-page-add-link-label')
  await expect(label).toBeEnabled()
  await label.pressSequentially('Cabin')
  await page
    .getByTestId('landing-page-add-link-url')
    .pressSequentially(`https://example.com/cabin-${randomSuffix()}`)
  await page.getByTestId('landing-page-add-item-button').click()
  await page.getByTestId('landing-page-save-content').click()
  await expect(
    page.getByText('This entry is no longer available. Copy your changes before reloading.'),
  ).toBeVisible()
  await expect(page.getByText('Cabin', { exact: true })).toBeVisible()
  await expect(page.getByText('Unsaved changes')).toBeVisible()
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
      const remove = other.getByTestId('page-forms-delete')
      await expect(remove).toBeEnabled()
      await remove.click()
      await other.getByTestId('page-forms-delete-confirm').click()
      await expect(other.getByTestId('landing-pages-create-button')).toBeVisible()
    })
    const title = page.getByLabel('Titre', { exact: true })
    await expect(title).toBeEnabled()
    await title.clear()
    await title.pressSequentially('Vacances')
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
