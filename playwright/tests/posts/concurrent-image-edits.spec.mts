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
