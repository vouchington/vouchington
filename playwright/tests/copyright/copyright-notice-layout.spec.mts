import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Page } from '../../helpers/test.mts'
import { loginAsMfaUser, withCleanUser } from '../../helpers/auth.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import { encodeScopedPreciseTimestampCursor } from '../../../backend/modules/pagination/index.mts'
import { copyrightAcceptedNoticeCursorScope } from '../../../backend/services/copyright-notices/read-models.mts'
import { assertNoHorizontalScroll, requireTestValue } from '@vouchington/playwright'

async function assertNoticeFormAlignsWithReports(
  page: Page,
  viewport: { width: number; height: number },
  expectSidebar: boolean,
) {
  const staff = requireTestValue(
    await createTestUser({ administrator: true }),
    'Staff user missing',
  )
  await page.setViewportSize(viewport)
  await loginAsMfaUser(page, staff.id)

  await navigateTo(page, '/reports')
  if (expectSidebar) {
    await ensureSidebarOpen(page)
  }
  const reportsHeading = page.getByTestId('reports-heading')
  await expect(reportsHeading).toBeVisible()
  const reportsBox = requireTestValue(
    await reportsHeading.boundingBox(),
    'Expected reports heading bounding box',
  )

  if (!expectSidebar) {
    await page.getByTestId('sidebar-trigger').click()
  }
  await page.getByTestId('sidebar-footer-more-toggle').click()
  const copyrightLink = page.getByTestId('footer-site-link-copyright')
  await expect(copyrightLink).toBeVisible()
  await copyrightLink.click()
  await expect(page).toHaveURL(/\/copyright$/)
  if (!expectSidebar) {
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }

  const submitNoticeLink = page.getByRole('link', {
    name: 'Submit a copyright notice',
    exact: true,
  })
  await expect(submitNoticeLink).toBeVisible()
  await submitNoticeLink.click()
  await expect(page).toHaveURL(/\/copyright\/notices\/new$/)

  if (expectSidebar) {
    await ensureSidebarOpen(page)
  }
  await expect(page.getByRole('main')).toHaveCount(1)
  await expect(page).toHaveTitle(/Copyright notice/)
  expect(await page.title()).not.toBe('Vouchington')

  const form = page.getByTestId('copyright-notice-form')
  await expect(form).toBeVisible()
  const formBox = requireTestValue(
    await form.boundingBox(),
    'Expected copyright notice form bounding box',
  )
  expect(Math.abs(formBox.x - reportsBox.x)).toBeLessThanOrEqual(1)
  await assertNoHorizontalScroll(page)
}

test.describe('Copyright notice form layout and notices empty state', () => {
  test('notice form aligns with app pages, has one main landmark, and has a specific title at 1440px', async ({
    page,
  }) => {
    await assertNoticeFormAlignsWithReports(page, { width: 1440, height: 900 }, true)
  })

  test('notice form aligns with app pages, has one main landmark, and has a specific title at 390px', async ({
    page,
  }) => {
    await assertNoticeFormAlignsWithReports(page, { width: 390, height: 844 }, false)
  })

  test('/copyright/notices renders the empty state when no accepted notices exist on the page', async ({
    page,
  }) => {
    // The accepted notices list is global in the shared Playwright database where parallel specs
    // seed accepted cases. Seeking past the Unix epoch deterministically yields an empty page from
    // the real backend without mutating other workers' data.
    const emptyCursor = encodeScopedPreciseTimestampCursor(
      '1970-01-01T00:00:00.000000Z',
      '00000000-0000-0000-0000-000000000000',
      copyrightAcceptedNoticeCursorScope,
    )
    await withCleanUser(page)
    // ast-grep-ignore: playwright-no-query-string-navigation -- /copyright/notices is a global SSR list with no filter control; an epoch cursor deep link is the only parallel-safe way to render its empty state in the shared Playwright DB
    await navigateTo(page, `/copyright/notices?after=${encodeURIComponent(emptyCursor)}`)

    await expect(page.getByRole('main')).toHaveCount(1)
    await expect(page).toHaveTitle(/Accepted copyright notices/)
    await expect(page.getByTestId('empty-state')).toBeVisible()
    await expect(page.getByTestId('empty-state-title')).toHaveText('No accepted copyright notices')
    await expect(page.getByTestId('empty-state-description')).toHaveText(
      'Accepted notices appear here once the review is finished.',
    )
  })
})
