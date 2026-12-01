import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '../../helpers/test.mts'
import { PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS } from '../../helpers/browser-state.mts'
import {
  navigateTo,
  randomSuffix,
  resetAnonymousBrowserStateBeforeNavigation,
} from 'vouchington-tooling/playwright'
import { TEST_USER_ID } from '../../../integration-tests/web/helpers/constants.mts'
import {
  insertTestImage,
  insertTestPostImage,
} from '../../../backend/test-helpers/entities/images.mts'
import { allowTestPostImageDelivery } from '../../../backend/test-helpers/entities/post-images.mts'
import { insertTestPost } from '../../../backend/test-helpers/entities/posts.mts'

async function lookUpHostedUse(page: Page, path: string) {
  const targetUrl = page.getByLabel('Hosted use URL')
  await targetUrl.pressSequentially(`${new URL(page.url()).origin}${path}`)
  await page.getByRole('button', { name: 'Find hosted material' }).click()
}

test.describe('Signed-out copyright notice filing', () => {
  test('a missing post gets the not-found copy, with no error toast, and points to the form, not to email', async ({
    page,
  }) => {
    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await navigateTo(page, '/copyright/notices/new')
    await expect(page.getByTestId('copyright-notice-form-submit')).toBeAttached()
    await expect(page.getByTestId('copyright-notice-target-picker-resolve')).toBeAttached()

    await lookUpHostedUse(page, `/discussion/no-such-post-${randomSuffix()}`)
    const notFound = page.getByTestId('copyright-target-not-found')
    await expect(notFound).toBeVisible()
    await expect(page.locator('[data-sonner-toast][data-type="error"]')).toHaveCount(0)
    await expect(notFound).not.toContainText(/e-?mail/i)
    await expect(notFound).not.toContainText(/designated agent/i)
    await expect(
      page.getByTestId('copyright-designated-agent-hint').getByRole('link'),
    ).toHaveAttribute('href', '/copyright/designated-agent')
  })

  test.describe('Lookup outage', () => {
    test.use({
      allowErrorToasts:
        'The test fails the post lookup with a 500 on purpose, which shows the lookup error toast',
      expectedServerErrors: [
        { pattern: /\/api\/v1\/posts\/outage-post/, reason: 'Mocked 500 asserts the outage copy' },
      ],
    })

    test('an outage says the lookup is unavailable, not that the page is missing', async ({
      page,
    }) => {
      await page.route('**/api/v1/posts/outage-post*', route =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Internal Server Error' }),
        }),
      )
      await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
      await navigateTo(page, '/copyright/notices/new')
      await expect(page.getByTestId('copyright-notice-target-picker-resolve')).toBeAttached()

      await lookUpHostedUse(page, '/discussion/outage-post')
      await expect(page.getByTestId('copyright-target-unavailable')).toBeVisible()
      await expect(page.getByTestId('copyright-target-not-found')).toHaveCount(0)
    })
  })

  test('a page without hosted images and a link that is not a Voucha page each get their own message', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const slug = `copyright-no-images-${suffix}`
    await insertTestPost({
      title: `Copyright no images ${suffix}`,
      slug,
      createdById: TEST_USER_ID,
      markdown: 'Post without a hosted image.',
    })
    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await navigateTo(page, '/copyright/notices/new')
    await expect(page.getByTestId('copyright-notice-target-picker-resolve')).toBeAttached()

    await lookUpHostedUse(page, `/discussion/${slug}`)
    await expect(page.getByTestId('copyright-target-no-images')).toBeVisible()
    await expect(page.getByTestId('copyright-target-not-found')).toHaveCount(0)

    await page.getByLabel('Hosted use URL').clear()
    await lookUpHostedUse(page, `/not-a-supported-page-${suffix}`)
    await expect(page.getByTestId('copyright-target-invalid-url')).toBeVisible()
    await expect(page.getByTestId('copyright-target-no-images')).toHaveCount(0)
  })

  test('a signed-out rights holder files a notice and sees how the case is tracked', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const slug = `copyright-guest-${suffix}`
    const postId = await insertTestPost({
      title: `Copyright guest filing ${suffix}`,
      slug,
      createdById: TEST_USER_ID,
      markdown: 'Post with a hosted image.',
    })
    const imageId = await insertTestImage(TEST_USER_ID)
    await insertTestPostImage({ postId, imageId })
    await allowTestPostImageDelivery({ postId, imageId })

    // Copyright intake needs S3 and SES configuration that the Playwright stack does not have,
    // so only the submit is stubbed; the lookup above it runs against the real API as a guest.
    const noticeId = randomUUID()
    await page.route('**/api/v1/copyright-notices', route =>
      route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ copyright_notice: { id: noticeId }, is_duplicate: false }),
      }),
    )

    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await navigateTo(page, '/copyright/notices/new')
    await page.getByLabel('Full legal name').pressSequentially(`Rights Holder ${suffix}`)
    await page.getByLabel('Mailing address').pressSequentially('1 Example Street, Springfield')
    await page.getByLabel('Email address').pressSequentially(`tests+${suffix}@voucha.ai`)
    await page.getByLabel('Copyrighted work').pressSequentially(`Photograph ${suffix}`)
    await lookUpHostedUse(page, `/discussion/${slug}`)
    // The image choice only exists once the lookup resolves, so wait on it by name instead of
    // taking the first checkbox, which is a declaration while the lookup is still in flight.
    await page.getByRole('checkbox', { name: /Image 1/ }).check()
    await page.getByLabel(/good-faith belief/).check()
    await page.getByLabel(/penalty of perjury/).check()
    await page.getByLabel('Electronic signature').pressSequentially(`Rights Holder ${suffix}`)
    const submit = page.getByRole('button', { name: 'Submit notice' })
    await expect(submit).toBeEnabled()
    await submit.click()

    const receipt = page.getByTestId('copyright-guest-receipt')
    await expect(receipt).toContainText(noticeId)
    await expect(receipt).toContainText(`/copyright/notices/${noticeId}/guest`)
    await expect(page).toHaveURL(/\/copyright\/notices\/new$/)
  })
})
