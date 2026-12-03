import { test, expect, type Page, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import {
  TEST_PNG,
  navigateTo,
  randomSuffix,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'
import { insertTestImage } from '../../../backend/test-helpers/entities/images.mts'
import { allowTestTopicSurfaceImageDelivery } from '../../../backend/test-helpers/entities/image-surface-placements.mts'
import { setTestTopicSurfaceImages } from '../../../backend/test-helpers/entities/media-surface-writes.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

const mockImages = (page: Page) =>
  page.route(
    url => new URL(url.toString()).pathname.startsWith('/images/'),
    route => route.fulfill({ body: TEST_PNG, contentType: 'image/png', status: 200 }),
  )

const waitForTopicPatch = (page: Page, topicId: string) =>
  page.waitForResponse(
    r =>
      r.request().method() === 'PATCH' && r.url().includes(`/api/v1/topics/${topicId}`) && r.ok(),
  )

async function mockTopicImageUploads(page: Page, imageId: string) {
  await page.route('**/api/v1/images/upload-url', async route => {
    const origin = new URL(route.request().url()).origin
    await route.fulfill({
      json: {
        upload: {
          image_id: imageId,
          upload_url: `${origin}/mock-s3-upload/${imageId}`,
          content_type: route.request().postDataJSON().content_type,
          expires_at: new Date(Date.now() + 60_000).toISOString(),
        },
      },
    })
  })
  await page.route('**/mock-s3-upload/*', async route => {
    expect(route.request().method()).toBe('PUT')
    await route.fulfill({ status: 200 })
  })
  await page.route('**/api/v1/images/*/completions', async route => {
    await route.fulfill({ json: { image: { id: imageId, upload_status: 'complete' } } })
  })
  await page.route('**/api/v1/images/*/upload-state', async route => {
    await route.fulfill({
      json: {
        upload_state: {
          id: imageId,
          upload_status: 'complete',
          upload_error: null,
          ready: true,
          blocked: false,
        },
      },
    })
  })
}

test.describe('Topic Images - Upload UI', () => {
  test.use({ storageState: AUTH_STATE })

  // Separate topics per scenario: each is seeded in beforeAll before any page navigates
  // there, so the entity cache is populated with the correct image IDs on first access.
  let plainTopicId: string
  let uploadedLogoId: string
  let logoTopicId: string
  let heroTopicId: string
  let replacementHeroImageId: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const s1 = randomSuffix()
    const plain = await insertTestTopic(`Upload UI Test ${s1}`, `upload-ui-test-${s1}`)
    plainTopicId = plain.id
    uploadedLogoId = await insertTestImage(TEST_USER_ID)

    const s2 = randomSuffix()
    const logoTopic = await insertTestTopic(`Logo Test ${s2}`, `logo-test-${s2}`)
    logoTopicId = logoTopic.id
    const logoImageId = await insertTestImage(TEST_USER_ID)
    await setTestTopicSurfaceImages(logoTopicId, { logoImageId })
    await allowTestTopicSurfaceImageDelivery({
      topicId: logoTopicId,
      imageId: logoImageId,
      surfaceKind: 'topic-logo-image',
    })

    const s3 = randomSuffix()
    const heroTopic = await insertTestTopic(`Hero Test ${s3}`, `hero-test-${s3}`)
    heroTopicId = heroTopic.id
    const heroImageId = await insertTestImage(TEST_USER_ID)
    await setTestTopicSurfaceImages(heroTopicId, { heroImageId })
    await allowTestTopicSurfaceImageDelivery({
      topicId: heroTopicId,
      imageId: heroImageId,
      surfaceKind: 'topic-hero-image',
    })
    replacementHeroImageId = await insertTestImage(TEST_USER_ID)
  })

  test('uploads a topic logo in settings/about and persists it across reload', async ({ page }) => {
    await mockImages(page)
    await mockTopicImageUploads(page, uploadedLogoId)

    await navigateTo(page, `/topic/${plainTopicId}/settings/about`)
    await waitForBelowFoldHydration(page)

    await expect(page.getByTestId('topic-images-heading')).toBeVisible()
    const logoUpload = page.getByTestId('topic-image-logo-upload')
    await expect(logoUpload).toHaveCount(1)
    await expect(logoUpload).toBeEnabled()
    await expect(page.getByTestId('topic-image-hero-upload')).toHaveCount(1)
    await expect(page.getByTestId('topic-image-logo-upload-trigger')).toBeVisible()
    await expect(page.getByTestId('topic-image-hero-upload-trigger')).toBeVisible()

    const patchResponse = waitForTopicPatch(page, plainTopicId)
    await logoUpload.setInputFiles({
      name: 'logo.png',
      mimeType: 'image/png',
      buffer: Buffer.from(TEST_PNG),
    })
    await patchResponse

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Logo updated' }),
    ).toBeVisible()
    await expect(page.getByTestId('topic-image-logo-remove')).toBeVisible()

    await allowTestTopicSurfaceImageDelivery({
      topicId: plainTopicId,
      imageId: uploadedLogoId,
      surfaceKind: 'topic-logo-image',
    })
    await page.reload()
    await expect(page.getByTestId('logo-image-preview').locator('img')).toBeVisible()
    await expect(page.getByTestId('topic-image-logo-remove')).toBeVisible()
  })

  test('removes a seeded topic logo in settings/about and persists removal', async ({ page }) => {
    await mockImages(page)

    await navigateTo(page, `/topic/${logoTopicId}/settings/about`)
    await waitForBelowFoldHydration(page)

    const logoImg = page.getByTestId('logo-image-preview').locator('img')
    await expect(logoImg).toBeVisible()
    await expect(page.getByTestId('topic-image-logo-upload-trigger')).toBeVisible()
    const removeButton = page.getByTestId('topic-image-logo-remove')
    await expect(removeButton).toBeVisible()
    await expect(removeButton).toBeEnabled()

    const patchResponse = waitForTopicPatch(page, logoTopicId)
    await removeButton.click()
    await patchResponse

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Logo removed' }),
    ).toBeVisible()
    await expect(page.getByTestId('logo-image-preview')).toBeHidden()
    await expect(removeButton).toBeHidden()

    await page.reload()
    await expect(page.getByTestId('logo-image-preview')).toBeHidden()
    await expect(page.getByTestId('topic-image-logo-remove')).toBeHidden()
  })

  test('removes a seeded topic hero image and uploads a replacement hero image', async ({
    page,
  }) => {
    await mockImages(page)
    await mockTopicImageUploads(page, replacementHeroImageId)

    await navigateTo(page, `/topic/${heroTopicId}/settings/about`)
    await waitForBelowFoldHydration(page)

    const heroImg = page.getByTestId('hero-image-preview').locator('img')
    await expect(heroImg).toBeVisible()
    await expect(page.getByTestId('topic-image-hero-upload-trigger')).toBeVisible()
    const removeButton = page.getByTestId('topic-image-hero-remove')
    await expect(removeButton).toBeVisible()
    await expect(removeButton).toBeEnabled()

    const removeResponse = waitForTopicPatch(page, heroTopicId)
    await removeButton.click()
    await removeResponse

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Hero image removed' }),
    ).toBeVisible()
    await expect(page.getByTestId('hero-image-preview')).toBeHidden()

    const heroUpload = page.getByTestId('topic-image-hero-upload')
    await expect(heroUpload).toBeEnabled()
    const uploadResponse = waitForTopicPatch(page, heroTopicId)
    await heroUpload.setInputFiles({
      name: 'hero.png',
      mimeType: 'image/png',
      buffer: Buffer.from(TEST_PNG),
    })
    await uploadResponse

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Hero image updated' }),
    ).toBeVisible()
    await expect(page.getByTestId('topic-image-hero-remove')).toBeVisible()

    await allowTestTopicSurfaceImageDelivery({
      topicId: heroTopicId,
      imageId: replacementHeroImageId,
      surfaceKind: 'topic-hero-image',
    })
    await page.reload()
    await expect(page.getByTestId('hero-image-preview').locator('img')).toBeVisible()
    await expect(page.getByTestId('topic-image-hero-remove')).toBeVisible()
  })
})

test.describe('Topic Images - Detail Page', () => {
  test.use({ storageState: AUTH_STATE })

  let detailTopicId: string
  let detailTopicSlug: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    detailTopicSlug = `detail-image-test-topic-${suffix}`
    const topic = await insertTestTopic(`Detail Image Test Topic ${suffix}`, detailTopicSlug)
    detailTopicId = topic.id

    const imageId = await insertTestImage(TEST_USER_ID)
    await setTestTopicSurfaceImages(detailTopicId, { logoImageId: imageId })
    await allowTestTopicSurfaceImageDelivery({
      topicId: detailTopicId,
      imageId,
      surfaceKind: 'topic-logo-image',
    })
  })

  test('shows logo on topic detail, removes it from settings, and confirms removal on detail', async ({
    page,
  }) => {
    await mockImages(page)

    await navigateTo(page, `/topic/${detailTopicId}`)
    await expect(page.getByTestId('topic-logo')).toBeVisible()

    const settingsTab = page.getByTestId('topic-detail-tab-settings')
    await expect(settingsTab).toBeEnabled()
    await settingsTab.click()
    await expect(page.getByTestId('settings-tab-about')).toBeVisible()
    await page.getByTestId('settings-tab-about').click()

    await expect(page).toHaveURL(/\/topic\/[^/]+\/settings\/about$/)
    await expect(page.getByTestId('topic-settings-about')).toHaveAttribute('data-hydrated', 'true')
    await waitForBelowFoldHydration(page)
    await expect(page.getByTestId('logo-image-preview').locator('img')).toBeVisible()

    const removeButton = page.getByTestId('topic-image-logo-remove')
    await expect(removeButton).toBeVisible()
    await expect(removeButton).toBeEnabled()

    const patchResponse = waitForTopicPatch(page, detailTopicSlug)
    await removeButton.click()
    await patchResponse

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Logo removed' }),
    ).toBeVisible()

    await page.getByRole('heading', { level: 1 }).getByRole('link').click()
    await expect(page).toHaveURL(/\/topic\/[^/]+\/posts$/)
    await page.reload()
    await expect(page.getByTestId('topic-logo')).toHaveCount(0)
  })
})
