import { insertScoredPostTopicCategoryRelation } from '../../../backend/test-helpers/entities/entity-relations-posts.mts'
import { createEntityRelationWithElection } from '../../../backend/test-helpers/entities/dispatch.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import {
  createTestUser,
  insertTestPost,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
} from '../../../backend/test-helpers/index.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'

let rootPostId = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()

  const target = await createTestUser({ username: `rpt-comment-target-${suffix}` })
  if (!target) throw new Error('Failed to create target user')

  rootPostId = await insertTestPost({
    title: `Report comment test post ${suffix}`,
    slug: `rpt-comment-post-${suffix}`,
    createdById: target.id,
    markdown: 'Post used for report comment test.',
  })

  await insertTestPost({
    title: `Report comment test comment ${suffix}`,
    slug: `rpt-comment-cmt-${suffix}`,
    createdById: target.id,
    markdown: 'Comment used for report comment test.',
    postType: 'comment',
    rootId: rootPostId,
    parentId: rootPostId,
  })
})

test.describe('Report comment', () => {
  test.use({ storageState: AUTH_STATE })

  test('post detail keeps comment actions stable while admin panels load', async ({ page }) => {
    await openDiscussion(page, rootPostId)
    const { total, shifts } = await measureLayoutShifts(page)
    expect(total, `Layout shifts: ${JSON.stringify(shifts, null, 2)}`).toBeLessThan(0.01)
  })

  test('community post keeps comment actions stable with populated side sections', async ({
    page,
  }) => {
    const postId = await createCommunityDiscussion()
    await openDiscussion(page, postId)
    await expect(page.getByTestId('post-related-topics-heading')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Related Links' })).toBeVisible()
    const { total, shifts } = await measureLayoutShifts(page)
    expect(total, `Layout shifts: ${JSON.stringify(shifts, null, 2)}`).toBeLessThan(0.01)
  })

  test('signed-in user can report a comment via the kebab menu', async ({ page }) => {
    await navigateTo(page, `/discussion/${rootPostId}`)

    const kebabButton = page.getByTestId('report-menu-kebab-trigger')
    await expect(kebabButton).toBeVisible()
    await kebabButton.click()

    const reportMenuItem = page.getByTestId('report-menu-item')
    await expect(reportMenuItem).toBeVisible()
    await reportMenuItem.click()

    const dialog = page.getByTestId('report-dialog')
    await expect(dialog).toBeVisible()

    const spamRadio = page.getByTestId('report-reason-spam')
    await expect(spamRadio).toBeVisible()
    await spamRadio.click()

    const submitButton = page.getByTestId('report-submit')
    await expect(submitButton).toBeEnabled()
    await submitButton.click()

    await expect(dialog.getByTestId('report-success-message')).toBeVisible()
  })
})

async function openDiscussion(page: Page, postId: string) {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  // Paint the placeholder even when the local API could answer within a frame.
  await page.route(`**/api/v1/posts/${postId}/proof`, async route => {
    await page.evaluate(
      () =>
        new Promise<void>(resolve => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        }),
    )
    await route.continue()
  })
  await navigateTo(page, `/discussion/${postId}`)
  await expect(page.getByTestId('report-menu-kebab-trigger')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Proof' })).toContainText('No proof attached.')

  await expect(page.getByRole('heading', { name: 'Share your experience' })).toBeVisible()
}

async function measureLayoutShifts(page: Page) {
  const shifts = await page.evaluate(async () => {
    await document.fonts.ready
    // Let Chromium paint the resolved panel before reading the navigation's buffered entries.
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
    if (!PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
      throw new Error('Layout shift measurement is unavailable')
    }
    const observer = new PerformanceObserver(() => {})
    observer.observe({ type: 'layout-shift', buffered: true })
    const entries = observer.takeRecords()
    observer.disconnect()
    const measured = []
    for (const entry of entries) {
      const { hadRecentInput, value, sources } = entry as PerformanceEntry & {
        hadRecentInput: boolean
        value: number
        sources: {
          node: Node | null
          previousRect: DOMRectReadOnly
          currentRect: DOMRectReadOnly
        }[]
      }
      if (hadRecentInput) continue
      measured.push({
        value,
        sources: sources.map(({ node, previousRect, currentRect }) => {
          const element = node instanceof Element ? node : node?.parentElement
          return {
            node: element
              ? [
                  element.localName,
                  element.id,
                  element.getAttribute('data-pw'),
                  element.getAttribute('role'),
                  ...element.classList,
                ]
                  .filter(Boolean)
                  .join(' ')
              : (node?.nodeName ?? 'removed'),
            previousRect: previousRect.toJSON(),
            currentRect: currentRect.toJSON(),
          }
        }),
      })
    }
    return measured
  })
  const total = shifts.reduce((sum, entry) => sum + entry.value, 0)
  return { total, shifts }
}

async function createCommunityDiscussion() {
  const suffix = randomSuffix()
  const author = await createTestUser({ username: `rpt-community-${suffix}` })
  if (!author) throw new Error('Failed to create community post author')
  const { id: communityId } = await insertTestCommunity({
    createdById: author.id,
    visibility: 'public',
  })
  await insertTestCommunityMember({ communityId, userId: author.id, role: 'owner' })
  const postId = await insertTestPost({
    title: `Community discussion ${suffix}`,
    slug: `rpt-community-post-${suffix}`,
    createdById: author.id,
    communityId,
    markdown: 'Discussion with related topics and links.',
  })
  await insertTestCommunityPostReview({ communityId, postId, submittedById: author.id })
  await insertScoredPostTopicCategoryRelation(
    postId,
    '019c64e6-f713-7bf3-8b1e-a869aa7c9cf1',
    author.id,
  )
  await createEntityRelationWithElection(
    postId,
    '019c64e6-f8b0-7000-b000-000000000003',
    author.id,
    1,
  )
  await insertTestPost({
    title: '',
    slug: `rpt-community-reply-${suffix}`,
    createdById: author.id,
    postType: 'comment',
    markdown: 'Community reply.',
    rootId: postId,
    parentId: postId,
  })
  return postId
}
