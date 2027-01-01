import { expect, test, type Page } from '../../helpers/test.mts'
import { randomSuffix } from '@vouchington/playwright'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { loseNextReply } from '../../helpers/lose-next-reply.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { createEligibleTestUser } from '../../helpers/contribution-users.mts'

async function seedPendingRecommendation(page: Page) {
  const suffix = randomSuffix()
  const originalTitle = `Rec Edit ${suffix}`
  const topicSlug = `rec-edit-${suffix}`
  const user = await createEligibleTestUser(`pw-rec-edit-${suffix}`)

  await loginAsUser(page, user.id)
  const res = await apiRequest(page, 'POST', '/api/v1/posts', {
    post_type: 'topic_recommendation',
    title: `Recommend ${originalTitle}`,
    markdown: 'Initial recommendation body.',
    topic_title: originalTitle,
    topic_slug: topicSlug,
  })
  expect(res.ok()).toBe(true)

  const { post } = (await res.json()) as { post: { id: string; slug: string } }
  return { userId: user.id, originalTitle, topicSlug, postId: post.id, postSlug: post.slug }
}

test.describe('Topic recommendation edit', () => {
  test.describe('Keyboard save recovery', () => {
    test.use({ allowErrorToasts: 'Checks the conflict on the first save before retrying.' })

    test('owner edits a pending topic recommendation and saves changes', async ({ page }) => {
      const { originalTitle, topicSlug, postId, postSlug } = await seedPendingRecommendation(page)
      const updatedTitle = `Updated Rec ${randomSuffix()}`

      await navigateTo(page, `/topic-recommendations/${postSlug}/edit`)

      const titleInput = page.getByTestId('topic-recommendation-form-topic-title')
      await expect(titleInput).toHaveValue(originalTitle)

      await titleInput.fill(updatedTitle)
      await page
        .getByTestId('topic-recommendation-form-markdown')
        .fill('Updated recommendation description for Playwright flow.')

      const gate = Promise.withResolvers<void>()
      await page.route(
        `**/api/v1/posts/${postId}`,
        async route => {
          await gate.promise
          await route.fulfill({ status: 409, json: { error: 'Conflict' } })
        },
        { times: 1 },
      )
      await titleInput.press('Enter')
      try {
        await expect(page.getByTestId('topic-recommendation-form-markdown')).toBeDisabled()
        await expect(titleInput).toBeFocused()
        await expect(titleInput).not.toBeEditable()
        await page.keyboard.type('x')
        await expect(titleInput).toHaveValue(updatedTitle)
        await expect(page.getByTestId('topic-recommendation-form-topic-type')).toBeDisabled()
        await expect(page.getByTestId('topic-recommendation-form-cancel')).toBeDisabled()
      } finally {
        gate.resolve()
      }
      await expect(page.getByText('Conflict', { exact: true })).toBeVisible()
      await expect(titleInput).toBeEditable()
      await expect(titleInput).toBeFocused()
      const updateResponsePromise = page.waitForResponse(
        response =>
          response.url().includes(`/api/v1/posts/${postId}`) &&
          response.request().method() === 'PATCH',
      )
      await titleInput.press('Enter')
      const updateResponse = await updateResponsePromise
      expect(updateResponse.ok()).toBe(true)

      await expect(page).toHaveURL('/topic-recommendations')
      const row = page.getByTestId(`topic-recommendation-row-${topicSlug}`)
      await expect(row).toBeVisible()
      await expect(row.getByTestId('topic-recommendation-row-title')).toContainText(updatedTitle)

      await reloadPage(page)
      await expect(
        page
          .getByTestId(`topic-recommendation-row-${topicSlug}`)
          .getByTestId('topic-recommendation-row-title'),
      ).toContainText(updatedTitle)
    })
  })

  test('cancelling an edit returns to /topic-recommendations without saving', async ({ page }) => {
    const { originalTitle, topicSlug, postSlug } = await seedPendingRecommendation(page)

    await navigateTo(page, `/topic-recommendations/${postSlug}/edit`)

    await page.getByTestId('topic-recommendation-form-topic-title').fill('Unsaved Title Change')
    await page.getByTestId('topic-recommendation-form-cancel').click()

    await expect(page).toHaveURL('/topic-recommendations')
    const row = page.getByTestId(`topic-recommendation-row-${topicSlug}`)
    await expect(row).toBeVisible()
    await expect(row.getByTestId('topic-recommendation-row-title')).toContainText(originalTitle)
    await expect(
      page
        .getByTestId('topic-recommendation-row-title')
        .filter({ hasText: 'Unsaved Title Change' }),
    ).toHaveCount(0)
  })
})

test.describe('Topic description recovery', () => {
  test.use({
    allowErrorToasts: 'The first reply times out after committing.',
    expectedServerErrors: [{ pattern: /\/api\/v1\/posts\//, reason: 'Simulated gateway timeout' }],
  })

  test('clears a description after its save response was lost', async ({
    page,
    withMonitoredPage,
  }) => {
    const { postId, postSlug, userId } = await seedPendingRecommendation(page)
    const path = `/topic-recommendations/${postSlug}/edit`
    const description = 'topic-recommendation-form-topic-markdown'
    const rationale = 'topic-recommendation-form-markdown'
    await navigateTo(page, path)
    const field = page.getByTestId(description)
    await expect(field).toHaveValue('')
    await field.fill('Temporary summary')
    const url = `**/api/v1/posts/${postId}`
    await loseNextReply(page, 'PATCH', url)
    const failed = page.waitForResponse(url)
    const submit = page.getByTestId('topic-recommendation-form-submit')
    await submit.click()
    expect((await failed).status()).toBe(504)
    await expect(submit).toBeEnabled()
    await withMonitoredPage(async second => {
      await loginAsUser(second, userId)
      await navigateTo(second, path)
      await expect(second.getByTestId(description)).toHaveValue('Temporary summary')
      await field.clear()
      await page.getByTestId(rationale).fill('Better rationale')
      await submit.click()
      await expect(page).toHaveURL('/topic-recommendations')
      await reloadPage(second)
      await expect(second.getByTestId(rationale)).toHaveValue('Better rationale')
      await expect(second.getByTestId(description)).toHaveValue('')
    })
  })
})
