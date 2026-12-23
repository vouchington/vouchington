import { expect, type Page } from './test.mts'
import { apiRequest } from './api-request.mts'
import { deleteTestPost } from '../../backend/test-helpers/entities/posts.mts'
import { softDeleteTopic } from '../../backend/test-helpers/entities/topics/deletion.mts'
import { TEST_USER_ID } from '../../integration-tests/web/helpers/constants.mts'
import { waitForBelowFoldHydration } from './hydration.mts'
import { randomSuffix } from '@vouchington/playwright'

export async function searchRecommendations(page: Page, query: string): Promise<void> {
  await waitForBelowFoldHydration(page)
  const searchInput = page.getByTestId('list-filters-search-input')
  await expect(searchInput).toBeVisible()
  await searchInput.fill(query)
  await page.getByTestId('list-filters-search-submit').click()
  await expect(page).toHaveURL(url => (url.searchParams.get('q') ?? '') === query.trim())
}

export async function seedTopicRecommendation(
  page: Page,
  cleanup: AsyncDisposableStack,
  status: 'pending' | 'approved' | 'rejected' = 'pending',
) {
  const suffix = randomSuffix()
  const topicSlug = `pw-topic-rec-${suffix}`
  const topicTitle = `Playwright Topic Rec ${suffix}`
  const response = await apiRequest(page, 'POST', '/api/v1/posts', {
    post_type: 'topic_recommendation',
    title: `Recommend ${topicTitle}`,
    markdown: 'Playwright test recommendation for E2E coverage.',
    topic_title: topicTitle,
    topic_slug: topicSlug,
  })
  if (!response.ok())
    throw new Error(`Create recommendation failed: ${response.status()} ${await response.text()}`)
  const postId = ((await response.json()) as { post: { id: string } }).post.id
  cleanup.defer(() => deleteTestPost(postId))

  if (status !== 'pending') {
    const action = status === 'approved' ? 'approvals' : 'rejections'
    const result = await apiRequest(
      page,
      'POST',
      `/api/v1/posts/${postId}/${action}`,
      status === 'approved' ? {} : { reason: 'Playwright test rejection reason' },
    )
    if (!result.ok()) throw new Error(`${action} failed: ${result.status()} ${await result.text()}`)
    if (status === 'approved') {
      const { topic_id: topicId } = (await result.json()) as { topic_id: string }
      cleanup.defer(() => softDeleteTopic(topicId, TEST_USER_ID))
    }
  }
  return { postId, topicSlug, topicTitle }
}
