import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  createTestPost,
  createTestTopic,
} from '../../../backend/test-helpers/entities/create-test-entities.mts'
import { insertTestPost } from '../../../backend/test-helpers/entities/posts.mts'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { createTestRssFeedItemWithUrl } from '../../../backend/test-helpers/entities/test-entities.mts'
import {
  insertTestStory,
  setTestItemStoryId,
} from '../../../backend/test-helpers/entities/stories.mts'
import { insertTestPostStory } from '../../../backend/test-helpers/entities/post-stories.mts'
import { canViewPost } from '../../../backend/services/posts/check-privacy-access.mts'

test.describe('Typed post tag management', () => {
  test.use({ storageState: AUTH_STATE })

  test('blog-post category tags attach a genuine searched topic', async ({ page }) => {
    const suffix = randomSuffix()
    const title = `Tag post blog-post ${suffix}`
    const post = await createTestPost({ title, post_type: 'blog_post' })
    const id = post.id
    const targetName = `Post category ${suffix}`
    await insertTestTopic(targetName, `post-category-${suffix}`, 'topic')
    await navigateTo(page, `/blog-post/${id}/tags/topic`)
    await expect(page.getByTestId('manage-tags-active-heading')).toHaveText('Category Topics')
    await expect(page.getByTestId('manage-post-tags-content')).toBeVisible()
    await page.getByTestId('tag-autocomplete-input-topic').pressSequentially(targetName)
    await page.getByTestId('tag-autocomplete-item-topic').filter({ hasText: targetName }).click()
    await expect(page.getByTestId('manage-tags-current-section')).toContainText(targetName)
  })

  test('experience category tags attach a genuine searched topic', async ({ page }) => {
    const suffix = randomSuffix()
    const title = `Tag post experience ${suffix}`
    const post = await createTestPost({ title, post_type: 'experience' })
    const id = post.id
    const targetName = `Post category ${suffix}`
    await insertTestTopic(targetName, `post-category-${suffix}`, 'topic')
    await navigateTo(page, `/experience/${id}/tags/topic`)
    await expect(page.getByTestId('manage-tags-active-heading')).toHaveText('Category Topics')
    await expect(page.getByTestId('manage-post-tags-content')).toBeVisible()
    await page.getByTestId('tag-autocomplete-input-topic').pressSequentially(targetName)
    await page.getByTestId('tag-autocomplete-item-topic').filter({ hasText: targetName }).click()
    await expect(page.getByTestId('manage-tags-current-section')).toContainText(targetName)
  })

  test('link category tags attach a genuine searched topic', async ({ page }) => {
    const suffix = randomSuffix()
    const title = `Tag post link ${suffix}`
    const post = await createTestPost({
      title,
      post_type: 'link',
      url: `https://example.com/tag-link-${suffix}`,
    })
    const id = post.id
    const targetName = `Post category ${suffix}`
    await insertTestTopic(targetName, `post-category-${suffix}`, 'topic')
    await navigateTo(page, `/link/${id}/tags/topic`)
    await expect(page.getByTestId('manage-tags-active-heading')).toHaveText('Category Topics')
    await expect(page.getByTestId('manage-post-tags-content')).toBeVisible()
    await page.getByTestId('tag-autocomplete-input-topic').pressSequentially(targetName)
    await page.getByTestId('tag-autocomplete-item-topic').filter({ hasText: targetName }).click()
    await expect(page.getByTestId('manage-tags-current-section')).toContainText(targetName)
  })

  test('story category tags attach a genuine searched topic', async ({ page }) => {
    const suffix = randomSuffix()
    const title = `Tag post story ${suffix}`
    const user = requireTestValue(await createTestUser(), 'Story fixture owner missing')
    const sourceTopic = await createTestTopic({
      user,
      name: `Tag story source ${suffix}`,
      slug: `tag-story-source-${suffix}`,
    })
    const feed = await insertTestRssFeed(sourceTopic.id, suffix)
    const story = await insertTestStory({ title })
    const item = await createTestRssFeedItemWithUrl(feed.id)
    await setTestItemStoryId(item.id, story.id)
    const id = await insertTestPost({
      title,
      slug: `tag-story-${suffix}`,
      markdown: '',
      postType: 'story',
      createdById: user.id,
    })
    await insertTestPostStory(id, story.id, user.id)
    expect(await canViewPost(user, { id })).toBe(true)
    const targetName = `Post category ${suffix}`
    await insertTestTopic(targetName, `post-category-${suffix}`, 'topic')
    await loginAsUser(page, user.id)
    await navigateTo(page, `/story/${id}/tags/topic`)
    await expect(page.getByTestId('manage-tags-active-heading')).toHaveText('Category Topics')
    await expect(page.getByTestId('manage-post-tags-content')).toBeVisible()
    await page.getByTestId('tag-autocomplete-input-topic').pressSequentially(targetName)
    await page.getByTestId('tag-autocomplete-item-topic').filter({ hasText: targetName }).click()
    await expect(page.getByTestId('manage-tags-current-section')).toContainText(targetName)
  })
})
