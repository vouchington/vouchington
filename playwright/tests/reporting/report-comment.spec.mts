import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { createTestUser, insertTestPost } from '../../../backend/test-helpers/index.mts'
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
    // Paint the placeholder even when the local API could answer within a frame.
    await page.route(`**/api/v1/posts/${rootPostId}/proof`, async route => {
      await page.evaluate(
        () =>
          new Promise<void>(resolve => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          }),
      )
      await route.continue()
    })
    await navigateTo(page, `/discussion/${rootPostId}`)
    await expect(page.getByTestId('report-menu-kebab-trigger')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Proof' })).toContainText('No proof attached.')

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
