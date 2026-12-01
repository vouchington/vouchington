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
  await targetUrl.clear()
  await targetUrl.pressSequentially(`${new URL(page.url()).origin}${path}`)
  const resolveButton = page.getByTestId('copyright-notice-target-picker-resolve')
  await expect(resolveButton).toBeEnabled()
  await resolveButton.click()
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

  test('not-found, no-images, invalid-url, and image-bearing lookups each render distinct feedback', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const noImageSlug = `copyright-no-images-${suffix}`
    await insertTestPost({
      title: `Copyright no images ${suffix}`,
      slug: noImageSlug,
      createdById: TEST_USER_ID,
      markdown: 'Post without a hosted image.',
    })
    const withImageSlug = `copyright-with-image-${suffix}`
    const postId = await insertTestPost({
      title: `Copyright with image ${suffix}`,
      slug: withImageSlug,
      createdById: TEST_USER_ID,
      markdown: 'Post with a hosted image.',
    })
    const imageId = await insertTestImage(TEST_USER_ID)
    await insertTestPostImage({ postId, imageId })
    await allowTestPostImageDelivery({ postId, imageId })

    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await navigateTo(page, '/copyright/notices/new')
    await expect(page.getByTestId('copyright-notice-target-picker-resolve')).toBeAttached()

    await lookUpHostedUse(page, `/discussion/no-such-post-${suffix}`)
    const notFound = page.getByTestId('copyright-target-not-found')
    await expect(notFound).toBeVisible()
    const notFoundText = (await notFound.textContent())?.trim() ?? ''
    expect(notFoundText.length).toBeGreaterThan(0)

    await lookUpHostedUse(page, `/discussion/${noImageSlug}`)
    const noImages = page.getByTestId('copyright-target-no-images')
    await expect(noImages).toBeVisible()
    await expect(notFound).toHaveCount(0)
    const noImagesText = (await noImages.textContent())?.trim() ?? ''
    expect(noImagesText.length).toBeGreaterThan(0)
    expect(noImagesText).not.toBe(notFoundText)

    await lookUpHostedUse(page, `/not-a-supported-page-${suffix}`)
    const invalidUrl = page.getByTestId('copyright-target-invalid-url')
    await expect(invalidUrl).toBeVisible()
    await expect(noImages).toHaveCount(0)
    const invalidUrlText = (await invalidUrl.textContent())?.trim() ?? ''
    expect(invalidUrlText.length).toBeGreaterThan(0)
    expect(invalidUrlText).not.toBe(noImagesText)
    expect(invalidUrlText).not.toBe(notFoundText)

    await lookUpHostedUse(page, `/discussion/${withImageSlug}`)
    const results = page.getByTestId('copyright-target-results')
    await expect(results).toBeVisible()
    await expect(results.getByRole('checkbox')).toHaveCount(1)
    await expect(notFound).toHaveCount(0)
    await expect(noImages).toHaveCount(0)
    await expect(invalidUrl).toHaveCount(0)
  })

  test('selecting a looked-up image enables submit and files a guest notice with a tracking receipt', async ({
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
    await expect(page.getByTestId('turnstile-widget')).toBeAttached()
    await page.getByLabel('Full legal name').pressSequentially(`Rights Holder ${suffix}`)
    await page.getByLabel('Mailing address').pressSequentially('1 Example Street, Springfield')
    await page.getByLabel('Email address').pressSequentially(`tests+${suffix}@voucha.ai`)
    await page.getByLabel('Copyrighted work').pressSequentially(`Photograph ${suffix}`)
    await page.getByLabel(/good-faith belief/).check()
    await page.getByLabel(/penalty of perjury/).check()
    await page.getByLabel('Electronic signature').pressSequentially(`Rights Holder ${suffix}`)

    const submit = page.getByTestId('copyright-notice-form-submit')
    await expect(submit).toBeDisabled()
    await expect(page.getByTestId('copyright-notice-form-missing-hint')).toBeVisible()

    await lookUpHostedUse(page, `/discussion/${slug}`)
    const results = page.getByTestId('copyright-target-results')
    await expect(results).toBeVisible()
    // Every other prerequisite (fields, declarations, Turnstile) is satisfied, so submit stays
    // disabled until the claimant selects an image from the resolved lookup results.
    await expect(submit).toBeDisabled()
    await results.getByRole('checkbox').check()
    await expect(submit).toBeEnabled()
    await expect(page.getByTestId('copyright-notice-form-missing-hint')).toHaveCount(0)
    await submit.click()

    const receipt = page.getByTestId('copyright-guest-receipt')
    await expect(receipt).toContainText(noticeId)
    await expect(receipt).toContainText(`/copyright/notices/${noticeId}/guest`)
    await expect(page).toHaveURL(/\/copyright\/notices\/new$/)
  })
})
