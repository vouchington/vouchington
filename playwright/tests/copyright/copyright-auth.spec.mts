import { navigateTo } from '../../helpers/hydration.mts'
import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS } from '../../helpers/browser-state.mts'
import {
  randomSuffix,
  requireTestValue,
  resetAnonymousBrowserStateBeforeNavigation,
} from '@vouchington/playwright'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import {
  insertTestImage,
  insertTestPostImage,
} from '../../../backend/test-helpers/entities/images.mts'
import { allowTestPostImageDelivery } from '../../../backend/test-helpers/entities/post-images.mts'
import { insertTestPost } from '../../../backend/test-helpers/entities/posts.mts'

async function fillCopyrightNoticeFields(page: Page, suffix: string) {
  await page.getByLabel('Full legal name').pressSequentially(`Rights Holder ${suffix}`)
  await page.getByLabel('Mailing address').pressSequentially('1 Example Street, Springfield')
  await page.getByLabel('Email address').pressSequentially(`tests+${suffix}@example.test`)
  await page.getByLabel('Copyrighted work').pressSequentially(`Photograph ${suffix}`)
  await page.getByLabel(/good-faith belief/).check()
  await page.getByLabel(/penalty of perjury/).check()
  await page.getByLabel('Electronic signature').pressSequentially(`Rights Holder ${suffix}`)
}

test.describe('Copyright notice authentication', () => {
  test('anonymous visitors see submit gated until hosted material is selected and can open the designated-agent page', async ({
    page,
  }) => {
    const suffix = randomSuffix()

    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await navigateTo(page, '/copyright/notices/new')

    await expect(page).toHaveURL(/\/copyright\/notices\/new$/)
    await expect(page.getByTestId('copyright-notice-form')).toBeVisible()
    const designatedAgentHint = page.getByTestId('copyright-designated-agent-hint')
    await expect(designatedAgentHint).toBeVisible()

    await fillCopyrightNoticeFields(page, suffix)

    await expect(page.getByTestId('copyright-notice-form-missing-hint')).toHaveText(
      'To submit: find and select the hosted material.',
    )
    await expect(page.getByTestId('copyright-notice-form-submit')).toBeDisabled()

    await designatedAgentHint.getByRole('link').click()
    // The notice is typed and unsent, so the form asks before the reader leaves it.
    await page.getByRole('alertdialog').getByRole('button', { name: 'Leave', exact: true }).click()
    await expect(page).toHaveURL(/\/copyright\/designated-agent$/)
    await expect(page.getByRole('heading', { name: 'Designated agent status' })).toBeVisible()
  })

  test('signed-in claimant looks up hosted material, submits a notice, and lands on the case list', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const claimant = requireTestValue(await createTestUser(), 'Copyright claimant missing')
    const slug = `copyright-auth-${suffix}`
    const postId = await insertTestPost({
      title: `Copyright auth filing ${suffix}`,
      slug,
      createdById: claimant.id,
      markdown: 'Post with a hosted image.',
    })
    const imageId = await insertTestImage(claimant.id)
    await insertTestPostImage({ postId, imageId })
    await allowTestPostImageDelivery({ postId, imageId })

    // Copyright intake needs S3 and SES configuration that the Playwright stack does not have,
    // so only the submit is stubbed; the lookup above it runs against the real API as the signed-in claimant.
    await page.route('**/api/v1/copyright-notices', route =>
      route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ copyright_notice: { id: randomUUID() }, is_duplicate: false }),
      }),
    )

    await loginAsUser(page, claimant.id)
    await navigateTo(page, '/copyright/notices/new')
    await expect(page.getByTestId('copyright-notice-form')).toBeVisible()

    await fillCopyrightNoticeFields(page, suffix)

    const targetUrl = page.getByLabel('Hosted use URL')
    await targetUrl.clear()
    await targetUrl.pressSequentially(`${new URL(page.url()).origin}/discussion/${slug}`)
    const resolveButton = page.getByTestId('copyright-notice-target-picker-resolve')
    await expect(resolveButton).toBeEnabled()
    await resolveButton.click()

    const results = page.getByTestId('copyright-target-results')
    await expect(results).toBeVisible()
    await results.getByRole('checkbox').check()

    const submit = page.getByTestId('copyright-notice-form-submit')
    await expect(submit).toBeEnabled()
    await submit.click()

    await expect(page).toHaveURL(/\/copyright\/notices$/)
    await expect(
      page
        .locator('[data-sonner-toast]')
        .filter({ hasText: 'Notice received. We will notify you about the review.' }),
    ).toBeVisible()
  })

  test('anonymous visitors redirected from the case list see an interactive login form', async ({
    page,
  }) => {
    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await navigateTo(page, '/copyright/notices')

    await expect(page).toHaveURL('/login?next=%2Fcopyright%2Fnotices')
    const emailInput = page.getByTestId('login-email-input')
    await expect(emailInput).toBeVisible()
    await emailInput.pressSequentially('claimant@example.test')
    await expect(emailInput).toHaveValue('claimant@example.test')
    await expect(page.getByTestId('login-continue-with-email-button')).toBeVisible()
  })
})
