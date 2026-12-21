import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { loginAsTestUser, loginAsUser } from '../../helpers/auth.mts'
import { openRadixDropdown, randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  createTestUser,
  getPostArchivedFields,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

function waitForArchiveResponse(page: Page, postId: string, slug: string, archive: boolean) {
  const archived = archive ? 'true' : 'false'
  return page.waitForResponse(response => {
    if (response.request().method() !== 'PATCH' || response.status() >= 400) return false
    const pathname = new URL(response.url()).pathname
    const matchesPost =
      pathname === `/api/v1/posts/${encodeURIComponent(postId)}` ||
      pathname === `/api/v1/posts/${encodeURIComponent(slug)}`
    if (!matchesPost) return false
    return (response.request().postData() ?? '').includes(`"archive":${archived}`)
  })
}

async function filterDiscussionsByNewestQuery(page: Page, query: string) {
  await page.waitForLoadState('load')
  await waitForBelowFoldHydration(page)
  const sortTrigger = page.getByRole('combobox', { name: 'Sort list' })
  await expect(sortTrigger).toBeVisible()
  await openRadixDropdown(sortTrigger)
  const newOption = page.getByRole('option', { name: 'New', exact: true })
  await expect(newOption).toBeAttached()
  await newOption.click()
  await expect(page).toHaveURL(url => url.searchParams.get('sort') === 'new')

  await page.getByLabel('Search list').fill(query)
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page).toHaveURL(
    url => url.searchParams.get('sort') === 'new' && url.searchParams.get('q') === query,
  )
}

test.describe('Post Archive', () => {
  test('owner can archive and unarchive from the edit page Advanced section', async ({
    page,
    withMonitoredPage,
  }) => {
    const suffix = randomSuffix()
    const title = `Post Archive Owner ${suffix}`
    const slug = `pw-post-archive-owner-${suffix}`
    const postId = await insertTestPost({
      title,
      slug,
      createdById: TEST_USER_ID,
      markdown: 'Post archive owner test.',
      postType: 'discussion',
    })

    const card = page.getByTestId('post-card-root').and(page.locator(`[data-post-slug="${slug}"]`))
    await loginAsTestUser(page)
    await navigateTo(page, '/discussions')
    await filterDiscussionsByNewestQuery(page, suffix)
    await expect(card).toBeVisible()

    await card.getByRole('link', { name: title }).click()
    await expect(page.getByTestId('post-detail-heading')).toContainText(title)
    await page.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
    await expect(page.getByTestId('edit-post-page-heading')).toHaveText('Edit Discussion')

    await page.getByTestId('post-form-advanced-toggle').click()
    const archiveButton = page.getByTestId('post-archive-button')
    await expect(archiveButton).toBeVisible()
    await expect(archiveButton).toHaveText('Archive')

    const archiveResponse = waitForArchiveResponse(page, postId, slug, true)
    await archiveButton.click()
    await archiveResponse
    await expect(archiveButton).toHaveText('Unarchive')
    expect((await getPostArchivedFields(postId))?.archived_at).not.toBeNull()

    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page).toHaveURL(`/discussion/${slug}`)
    await reloadPage(page)
    await waitForBelowFoldHydration(page)
    await expect(page.getByTestId('post-detail-heading')).toContainText(title)

    // The archived post must be gone from the public list. Check it in a second page so this page
    // stays on the post detail and reaches the edit page through the overflow menu.
    await withMonitoredPage(async listPage => {
      await loginAsTestUser(listPage)
      await navigateTo(listPage, '/discussions')
      await filterDiscussionsByNewestQuery(listPage, suffix)
      await expect(listPage.getByTestId('empty-state-title')).toHaveText('No results found')
      await expect(
        listPage.getByTestId('post-card-root').and(listPage.locator(`[data-post-slug="${slug}"]`)),
      ).toHaveCount(0)
    })

    await page.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
    await expect(page.getByTestId('edit-post-page-heading')).toHaveText('Edit Discussion')
    await page.getByTestId('post-form-advanced-toggle').click()
    const unarchiveButton = page.getByTestId('post-archive-button')
    await expect(unarchiveButton).toHaveText('Unarchive')

    const unarchiveResponse = waitForArchiveResponse(page, postId, slug, false)
    await unarchiveButton.click()
    await unarchiveResponse
    await expect(unarchiveButton).toHaveText('Archive')
    expect((await getPostArchivedFields(postId))?.archived_at).toBeNull()
  })

  test("admin can archive another user's post from the edit page", async ({ page }) => {
    const suffix = randomSuffix()
    const slug = `pw-post-archive-admin-${suffix}`
    const author = requireTestValue(
      await createTestUser({ username: `pw-archive-author-${suffix}` }),
      'Failed to create post author',
    )
    const postId = await insertTestPost({
      title: `Post Archive Admin ${suffix}`,
      slug,
      createdById: author.id,
      markdown: 'Post archive admin test.',
      postType: 'discussion',
    })

    await loginAsTestUser(page)
    await navigateTo(page, `/discussion/${postId}/edit`)
    await page.getByTestId('post-form-advanced-toggle').click()

    const archiveButton = page.getByTestId('post-archive-button')
    await expect(archiveButton).toBeVisible()
    const archiveResponse = waitForArchiveResponse(page, postId, slug, true)
    await archiveButton.click()
    await archiveResponse
    await expect(archiveButton).toHaveText('Unarchive')
    expect((await getPostArchivedFields(postId))?.archived_at).not.toBeNull()
  })

  test('non-owner cannot access the edit-page archive control', async ({ page }) => {
    const suffix = randomSuffix()
    const otherUser = requireTestValue(
      await createTestUser({ username: `pw-archive-other-${suffix}` }),
      'Failed to create other test user',
    )
    const postId = await insertTestPost({
      title: `Post Archive Non Owner ${suffix}`,
      slug: `pw-post-archive-nonowner-${suffix}`,
      createdById: TEST_USER_ID,
      markdown: 'Post archive non-owner test.',
      postType: 'discussion',
    })

    await loginAsUser(page, otherUser.id)
    await navigateTo(page, `/discussion/${postId}/edit`)

    await expect(page).toHaveURL(`/discussion/${postId}`)
    await expect(page.getByTestId('post-detail-heading')).toBeVisible()
    await expect(page.getByTestId('post-archive-button')).toHaveCount(0)
  })
})
