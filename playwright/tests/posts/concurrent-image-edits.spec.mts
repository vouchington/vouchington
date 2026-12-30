import { loginAsUser } from '../../helpers/auth.mts'
import {
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
} from '../../../backend/test-helpers/index.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { TEST_PNG, randomSuffix } from '@vouchington/playwright'
import {
  insertTestImage,
  insertTestPostImage,
} from '../../../backend/test-helpers/entities/images.mts'
import {
  allowTestPostImageDelivery,
  getTestPostImagePlacement,
} from '../../../backend/test-helpers/entities/post-images.mts'
import {
  insertTestReview,
  insertTestTopic,
} from '../../../backend/test-helpers/entities/topics.mts'
import { insertTestPost } from '../../../backend/test-helpers/entities/posts.mts'
import { TEST_USER_ID } from '../../../integration-tests/web/helpers/constants.mts'
test.use({ storageState: AUTH_STATE, allowErrorToasts: 'Asserts the stale photo edit conflict' })

test('changing a caption does not restore a removed photo', async ({ page, context }) => {
  const slug = `concurrent-images-${randomSuffix()}`
  const postId = await insertTestPost({
    slug,
    createdById: TEST_USER_ID,
    title: 'Holiday outing',
    markdown: 'Two photographs of the excursion.',
    postType: 'discussion',
  })
  const first = await insertTestImage(TEST_USER_ID)
  const second = await insertTestImage(TEST_USER_ID)
  for (const [orderIndex, caption] of ['Remove this one', 'Retain this one'].entries()) {
    const imageId = [first, second][orderIndex]!
    await insertTestPostImage({ postId, imageId, orderIndex, caption })
    await allowTestPostImageDelivery({ postId, imageId })
  }
  await context.route('**/images/**', route =>
    route.fulfill({ body: TEST_PNG, contentType: 'image/png' }),
  )
  const older = await context.newPage()
  for (const tab of [older, page]) {
    await navigateTo(tab, `/discussion/${slug}/edit`)
    await expect(tab.getByTestId('post-form-image-caption-input')).toHaveCount(2)
  }
  await page.getByTestId('post-form-images-fieldset-remove-image').first().click()
  await older.getByTestId('post-form-image-caption-input').last().fill('New caption')

  await page.getByTestId('post-form-submit').click()
  await expect(page.getByTestId('post-detail-heading')).toContainText('Holiday outing')
  const removed = await getTestPostImagePlacement(postId, first)
  expect(removed?.retirement_reason).toBe('owner_removed')
  const conflict = older.waitForResponse(
    response =>
      response.url().endsWith(`/posts/${postId}/images`) && response.request().method() === 'PUT',
  )
  await older.getByTestId('post-form-submit').click()
  expect((await conflict).status()).toBe(409)
  await expect(older.getByText(/photos changed in another tab/i)).toBeVisible()
  await expect(older.getByTestId('post-form-image-caption-input').last()).toHaveValue('New caption')
  expect(await getTestPostImagePlacement(postId, first)).toStrictEqual(removed)
  await reloadPage(page)
  await page.getByTestId('post-detail-overflow-trigger').click()
  await page.getByTestId('post-edit-button').click()
  await expect(page.getByTestId('post-form-image-caption-input')).toHaveCount(1)
})

test('retrying a conflicting photo edit keeps the saved review rating', async ({
  page,
  context,
}) => {
  const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  await loginAsUser(page, author.id)
  const topicId = await insertTestTopic({
    createdById: author.id,
    name: `Day trip ${randomSuffix()}`,
    slug: `trip-${randomSuffix()}`,
  })
  const postId = await insertTestReview({
    userId: author.id,
    title: 'A day at the lake',
    markdown:
      'We took the morning ferry across the lake to visit the nature reserve. The walking trails were easy to follow and offered lovely views of the surrounding mountains. I would recommend bringing lunch because there are no restaurants on the island.',
    topicRatings: [{ topicId, rating: 3 }],
  })
  const imageId = await insertTestImage(author.id)
  await insertTestPostImage({ postId, imageId, orderIndex: 0, caption: 'Original' })
  await allowTestPostImageDelivery({ postId, imageId })
  await context.route('**/images/**', route =>
    route.fulfill({ body: TEST_PNG, contentType: 'image/png' }),
  )
  const older = await context.newPage()
  for (const tab of [older, page]) {
    await navigateTo(tab, `/review/${postId}/edit`)
    await expect(tab.getByTestId('star-rating-3')).toBeEnabled()
    await expect(tab.getByTestId('star-rating-3')).toBeChecked()
  }
  await older.getByTestId('star-rating-5').check()
  const draft = older.getByTestId('post-form-image-caption-input')
  await draft.clear()
  await draft.pressSequentially('Morning crossing')
  const newerCaption = page.getByTestId('post-form-image-caption-input')
  await expect(newerCaption).toBeEnabled()
  await newerCaption.clear()
  await newerCaption.pressSequentially('Lake view')
  await page.getByTestId('post-form-submit').click()
  await expect(page.getByTestId('post-detail-heading')).toContainText('A day at the lake')

  const writes: string[] = []
  older.on('request', request => {
    if (request.method() === 'PUT' && request.url().endsWith(`/posts/${postId}/ratings`))
      writes.push(request.url())
  })
  for (let attempt = 0; attempt < 2; attempt++) {
    const conflict = older.waitForResponse(
      response =>
        response.url().endsWith(`/posts/${postId}/images`) && response.request().method() === 'PUT',
    )
    await older.getByTestId('post-form-submit').click()
    expect((await conflict).status()).toBe(409)
    await expect(older.getByTestId('post-form-submit')).toBeEnabled()
    await expect(draft).toHaveValue('Morning crossing')
    expect(writes).toHaveLength(1)
  }

  await reloadPage(page)
  await page.getByTestId('post-detail-overflow-trigger').click()
  await page.getByTestId('post-edit-button').click()
  await expect(page.getByTestId('star-rating-5')).toBeChecked()
  await expect(page.getByTestId('post-form-image-caption-input')).toHaveValue('Lake view')
})
