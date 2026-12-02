import { expect, test, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import {
  createTestPost,
  createTestUser,
  followUser,
  setUserMarkdown,
} from '../../../backend/test-helpers/index.mts'
import { createRandomString } from '../../../backend/test-helpers/data.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { navigateTo, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'
import { createProfileLink } from '../../../backend/services/my/profile-links.mts'
import { getAsideLocator } from '../../helpers/aside-locator.mts'

test.describe('Post Author Aside', () => {
  let authorId: string
  let authorUsername: string
  let viewerId: string
  let postSlug: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const unique = createRandomString(12)
    const author = await createTestUser()
    const viewer = await createTestUser()

    authorId = author!.id
    authorUsername = author!.username!
    viewerId = viewer!.id

    // Set author bio
    await setUserMarkdown(authorId, 'I write about travel and credit cards.')

    // Add a GitHub profile link
    await createProfileLink(authorId, {
      link_type: 'github',
      handle: `pw-author-${unique}`,
    })

    // Viewer follows the author
    await followUser(viewer!, author!)

    // Create post by author
    const post = await createTestPost({
      user: author!,
      title: `Author Aside Test ${unique}`,
      slug: `author-aside-test-${unique}`,
      post_type: 'discussion',
      markdown: 'Testing the author aside panel.',
    })
    postSlug = post.slug ?? post.id
  })

  test('byline link navigates to the author profile', async ({ page }) => {
    await navigateTo(page, `/discussion/${postSlug}`)

    const bylineLink = page.getByTestId('post-detail-byline-link')
    await expect(bylineLink).toBeVisible()
    await expect(bylineLink).toHaveAttribute('href', new RegExp(`/user/${authorUsername}`))

    await bylineLink.click()
    await expect(page).toHaveURL(new RegExp(`/user/${authorUsername}`))
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('viewer can unfollow and re-follow author from aside and state persists across reload', async ({
    page,
  }) => {
    await loginAsUser(page, viewerId)
    await navigateTo(page, `/discussion/${postSlug}`)
    await waitForBelowFoldHydration(page)

    await expect(page.getByTestId('post-author-aside-heading')).toBeVisible()
    await expect(page.getByTestId('post-author-aside-user-link')).toContainText(authorUsername)
    await expect(page.getByTestId('post-author-aside-bio')).toContainText(/I write about travel/)
    await expect(page.getByTestId('post-author-aside-read-more')).toBeVisible()

    const githubLink = page.getByTestId('profile-link-github')
    await expect(githubLink).toBeVisible()
    await expect(githubLink).toHaveAttribute('target', '_blank')

    const followBtn = getAsideLocator(page, 'follow-button')
    await expect(followBtn).toHaveAttribute('aria-pressed', 'true')

    const unfollowPromise = page.waitForResponse(
      r =>
        r.request().method() === 'DELETE' &&
        r.url().includes(`/api/v1/bookmarks/user/${authorId}/follow`) &&
        r.status() < 400,
    )
    await followBtn.click()
    await unfollowPromise
    await expect(followBtn).toHaveAttribute('aria-pressed', 'false')

    await page.reload()
    await waitForBelowFoldHydration(page)
    await expect(followBtn).toHaveAttribute('aria-pressed', 'false')

    const followPromise = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        r.url().includes(`/api/v1/bookmarks/user/${authorId}/follow`) &&
        r.status() < 400,
    )
    await followBtn.click()
    await followPromise
    await expect(followBtn).toHaveAttribute('aria-pressed', 'true')
  })

  test('Read more link in author aside opens the author profile', async ({ page }) => {
    await navigateTo(page, `/discussion/${postSlug}`)

    const readMoreLink = page.getByTestId('post-author-aside-read-more')
    await expect(readMoreLink).toBeVisible()

    await readMoreLink.click()
    await expect(page).toHaveURL(new RegExp(`/user/${authorUsername}`))
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('author viewing own post sees no Follow button and can open overflow menu', async ({
    page,
  }) => {
    await loginAsUser(page, authorId)
    await navigateTo(page, `/discussion/${postSlug}`)
    await waitForBelowFoldHydration(page)

    await expect(page.getByTestId('post-author-aside-heading')).toBeVisible()
    await expect(page.getByTestId('follow-button')).toHaveCount(0)

    await page.getByTestId('post-detail-overflow-trigger').click()
    await expect(page.getByTestId('post-edit-button')).toBeVisible()
  })
})
