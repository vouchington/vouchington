import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { TEST_PNG, randomSuffix, removeLocalStorageKeys } from 'vouchington-tooling/playwright'
import { selectNewSort } from '../../helpers/list-filters.mts'
import {
  insertTestImage,
  insertTestPostImage,
} from '../../../backend/test-helpers/entities/images.mts'
import { allowTestPostImageDelivery } from '../../../backend/test-helpers/entities/post-images.mts'
import { insertTestPost } from '../../../backend/test-helpers/entities/posts.mts'
import { setPostOpenAIModerationFlaggedOnly } from '../../../backend/test-helpers/index.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

test.describe('Post Images', () => {
  test.use({
    expectedServerErrors: [
      { pattern: /\/moderation\/exposure/, reason: 'Mocked 503 asserts the exposure gate retry' },
    ],
  })
  test.use({ storageState: AUTH_STATE })

  test('shows upload button in post form', async ({ page }) => {
    await navigateTo(page, '/discussions/create')

    await expect(page.getByTestId('post-image-upload')).toBeAttached()
    const addImageButton = page.getByTestId('post-image-upload-trigger')
    await expect(addImageButton).toBeVisible()
  })

  test('shows image thumbnail for a seeded post image', async ({ page }) => {
    const suffix = randomSuffix()
    const slug = `image-thumbnail-test-${suffix}`
    const postId = await insertTestPost({
      title: `Image Thumbnail Test ${suffix}`,
      slug,
      createdById: TEST_USER_ID,
      markdown: 'Post with an image attachment.',
    })
    const imageId = await insertTestImage(TEST_USER_ID)
    await insertTestPostImage({ postId, imageId })
    await allowTestPostImageDelivery({ postId, imageId })

    await page.route(
      url => new URL(url.toString()).pathname.startsWith('/images/'),
      route => route.fulfill({ body: TEST_PNG, contentType: 'image/png', status: 200 }),
    )

    await navigateTo(page, `/discussion/${slug}`)

    await expect(page.locator('img[src*="/images/"]')).toBeVisible()
  })

  test('renders images on post detail page for a seeded post', async ({ page }) => {
    const suffix = randomSuffix()
    const slug = `image-detail-test-${suffix}`
    const postId = await insertTestPost({
      title: `Image Detail Test ${suffix}`,
      slug,
      createdById: TEST_USER_ID,
      markdown: 'Post with an image attachment.',
    })
    const imageId = await insertTestImage(TEST_USER_ID)
    await insertTestPostImage({ postId, imageId })
    await allowTestPostImageDelivery({ postId, imageId })

    await page.route(
      url => new URL(url.toString()).pathname.startsWith('/images/'),
      route => route.fulfill({ body: TEST_PNG, contentType: 'image/png', status: 200 }),
    )

    await navigateTo(page, `/discussion/${slug}`)

    const postImage = page.locator('img[src*="/images/"]')
    await expect(postImage).toBeVisible()

    const src = await postImage.getAttribute('src')
    expect(src).toMatch(/\/images\/[^?]+\?w=\d+/)
  })

  test.describe('Failed moderator exposure load', () => {
    test.use({
      allowErrorToasts:
        'The test injects a 503 from the moderation exposure endpoint on purpose, which shows the "API request failed: Service Unavailable" error toast',
    })

    test('offers a retry when moderator exposure state cannot load', async ({ page }) => {
      const suffix = randomSuffix()
      const slug = `image-exposure-retry-${suffix}`
      const postId = await insertTestPost({
        title: `Image Exposure Retry ${suffix}`,
        slug,
        createdById: TEST_USER_ID,
        markdown: 'Sensitive post with an image.',
        clearanceStatus: 'in_review',
      })
      await setPostOpenAIModerationFlaggedOnly(postId, true)
      const imageId = await insertTestImage(TEST_USER_ID)
      await insertTestPostImage({ postId, imageId })
      await allowTestPostImageDelivery({ postId, imageId })
      await page.route('**/api/v1/moderation/exposure', route =>
        route.fulfill({ status: 503, body: '{}' }),
      )

      await navigateTo(page, `/discussion/${slug}`)
      await expect(page.locator('[data-sonner-toast][data-type="error"]')).toContainText(
        'Service Unavailable',
      )
      await expect(page.getByTestId('post-detail-images-exposure-gate-retry')).toBeVisible()
    })
  })

  test('opens fullscreen lightbox when post detail image is clicked', async ({ page }) => {
    const suffix = randomSuffix()
    const slug = `lightbox-test-${suffix}`
    const postId = await insertTestPost({
      title: `Lightbox Test ${suffix}`,
      slug,
      createdById: TEST_USER_ID,
      markdown: 'Post for lightbox testing.',
    })
    const imageId = await insertTestImage(TEST_USER_ID)
    await insertTestPostImage({ postId, imageId })
    await allowTestPostImageDelivery({ postId, imageId })

    await page.route(
      url => new URL(url.toString()).pathname.startsWith('/images/'),
      route => route.fulfill({ body: TEST_PNG, contentType: 'image/png', status: 200 }),
    )

    await navigateTo(page, `/discussion/${slug}`)

    // Lightbox should not be open initially
    await expect(page.getByRole('dialog')).toBeHidden()

    // Click the image button to open lightbox
    await page.getByTestId('post-detail-images-single-image').click()

    // Lightbox dialog should open
    await expect(page.getByRole('dialog')).toBeVisible()

    // Close by pressing Escape
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  })

  test('renders centered images and carousel arrows on multi-image post detail', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const slug = `multi-image-detail-${suffix}`
    const postId = await insertTestPost({
      title: `Multi-Image Detail Test ${suffix}`,
      slug,
      createdById: TEST_USER_ID,
      markdown: 'Post with multiple images.',
    })

    const imageId1 = await insertTestImage(TEST_USER_ID)
    const imageId2 = await insertTestImage(TEST_USER_ID)
    await insertTestPostImage({ postId, imageId: imageId1, orderIndex: 0 })
    await insertTestPostImage({ postId, imageId: imageId2, orderIndex: 1 })
    await Promise.all([
      allowTestPostImageDelivery({ postId, imageId: imageId1 }),
      allowTestPostImageDelivery({ postId, imageId: imageId2 }),
    ])

    await page.route(
      url => new URL(url.toString()).pathname.startsWith('/images/'),
      route => route.fulfill({ body: TEST_PNG, contentType: 'image/png', status: 200 }),
    )

    await navigateTo(page, `/discussion/${slug}`)

    // Both carousel nav buttons should be rendered
    await expect(page.getByTestId('carousel-previous').first()).toBeVisible()
    await expect(page.getByTestId('carousel-next').first()).toBeVisible()
    await expect(page.getByTestId('post-detail-images-carousel-image').first()).toBeVisible()
  })

  test('compact list view thumbnail navigates to post detail when clicked', async ({ page }) => {
    const suffix = randomSuffix()
    const slug = `compact-thumbnail-${suffix}`
    const postId = await insertTestPost({
      title: `Compact Thumbnail Test ${suffix}`,
      slug,
      createdById: TEST_USER_ID,
      markdown: 'Post for compact view testing.',
    })
    const imageId = await insertTestImage(TEST_USER_ID)
    await insertTestPostImage({ postId, imageId })
    await allowTestPostImageDelivery({ postId, imageId })

    await page.route(
      url => new URL(url.toString()).pathname.startsWith('/images/'),
      route => route.fulfill({ body: TEST_PNG, contentType: 'image/png', status: 200 }),
    )

    // Sort by newest so the freshly seeded post appears at the top of page 1
    // regardless of how many other posts exist in the (dirty) test database.
    await navigateTo(page, '/discussions')
    await selectNewSort(page)

    await removeLocalStorageKeys(page, ['list-style'])
    await reloadPage(page)

    // A first pointer interaction must wait until the hydrated trigger is actionable.
    const viewToggle = page.getByTestId('post-view-toggle-trigger')
    await expect(viewToggle).toBeEnabled()
    await expect(viewToggle).toHaveAttribute('aria-label', 'View: Card')
    await viewToggle.click()
    await expect(viewToggle).toHaveAttribute('aria-expanded', 'true')
    const compactOption = page.getByTestId('post-view-toggle-compact')
    await expect(compactOption).toBeVisible()
    await compactOption.click()

    // The compact preference survives a production client refresh.
    await reloadPage(page)
    await expect(viewToggle).toBeEnabled()
    await expect(viewToggle).toHaveAttribute('aria-label', 'View: Compact')

    // Keyboard selection remains available through the same hydrated Radix trigger.
    await viewToggle.press('Space')
    const cardOption = page.getByTestId('post-view-toggle-card')
    await expect(cardOption).toBeVisible()
    await cardOption.press('Enter')
    await expect(viewToggle).toHaveAttribute('aria-label', 'View: Card')
    await viewToggle.press('Space')
    await expect(compactOption).toBeVisible()
    await compactOption.press('Enter')
    await expect(viewToggle).toHaveAttribute('aria-label', 'View: Compact')

    // The thumbnail is wrapped in a <Link> to the post, so clicking it navigates directly.
    const thumbnail = page.locator(`img[alt="Compact Thumbnail Test ${suffix}"]`).first()
    await expect(thumbnail).toBeVisible()
    await thumbnail.scrollIntoViewIfNeeded()
    await thumbnail.click()

    // The thumbnail link uses the post slug
    await page.waitForURL(`**/discussion/${slug}`)
    await expect(page.getByTestId('post-detail-heading')).toContainText(
      `Compact Thumbnail Test ${suffix}`,
    )
  })
})
