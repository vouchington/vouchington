import { expect, test } from '../../helpers/test.mts'
import { navigateTo, storybookBundleHasStory } from 'vouchington-tooling/playwright'

// The global-error/error boundaries are triggered by SSR-side API failures, which cannot be
// injected via page.route() since server-to-backend requests bypass the browser network stack.
// They are verified via Vitest unit tests and Storybook.

async function requireStory(page: Parameters<typeof navigateTo>[0], id: string) {
  expect(await storybookBundleHasStory(page, id), `Storybook bundle is missing ${id}.`).toBe(true)
}

async function openStory(page: Parameters<typeof navigateTo>[0], id: string) {
  // ast-grep-ignore: playwright-no-query-string-navigation -- Storybook selects isolated story canvases via /storybook/iframe.html?id=<id>&viewMode=story; SSR error boundaries cannot be triggered via browser UI or page.route()
  await navigateTo(page, `/storybook/iframe.html?id=${id}&viewMode=story`)
}

test.describe('status page and error page rendering', { tag: '@smoke' }, () => {
  test.use({
    allowErrorPage: 'Storybook stories deliberately render the error pages under test',
  })

  test('StatusPage storybook story renders rate-limited variant', async ({ page }) => {
    await requireStory(page, 'design-system-shared-statuspage--rate-limited')
    await openStory(page, 'design-system-shared-statuspage--rate-limited')

    await expect(page.getByTestId('status-page-title')).toContainText('Too many requests')
    await expect(page.getByTestId('status-page-description')).toContainText(
      'sending requests too quickly',
    )
    await expect(page.getByTestId('status-page-home-link')).toBeVisible()
  })

  test('ErrorPage storybook story renders rate-limited variant', async ({ page }) => {
    await requireStory(page, 'design-system-shared-errorpage--rate-limited')
    await openStory(page, 'design-system-shared-errorpage--rate-limited')

    await expect(page.getByTestId('error-page')).toBeVisible()
    await expect(page.getByTestId('error-page-title')).toContainText('Too many requests')
    await expect(page.getByTestId('error-page-description')).toContainText(
      'sending requests too quickly',
    )
    await expect(page.getByTestId('error-page-retry-button')).toBeVisible()
    await expect(page.getByTestId('error-page-home-link')).toHaveAttribute('href', '/')
  })

  test('ErrorPage storybook story renders generic error variant', async ({ page }) => {
    await requireStory(page, 'design-system-shared-errorpage--generic-error')
    await openStory(page, 'design-system-shared-errorpage--generic-error')

    await expect(page.getByTestId('error-page-title')).toContainText('Something went wrong')
    await expect(page.getByTestId('error-page-retry-button')).toBeVisible()
  })

  test('GlobalError storybook story renders rate-limited variant', async ({ page }) => {
    await requireStory(page, 'design-system-shared-errorpage--global-error-rate-limited')
    await openStory(page, 'design-system-shared-errorpage--global-error-rate-limited')

    await expect(page.getByTestId('global-error-page')).toBeVisible()
    await expect(page.getByTestId('global-error-page-title')).toContainText('Too many requests')
    await expect(page.getByTestId('global-error-page-description')).toContainText(
      'sending requests too quickly',
    )
    await expect(page.getByTestId('global-error-page-retry-button')).toBeVisible()
    await expect(page.getByTestId('global-error-page-home-link')).toHaveAttribute('href', '/')
  })

  test('GlobalError storybook story renders generic error variant', async ({ page }) => {
    await requireStory(page, 'design-system-shared-errorpage--global-error-generic')
    await openStory(page, 'design-system-shared-errorpage--global-error-generic')

    await expect(page.getByTestId('global-error-page-title')).toContainText('Something went wrong')
    await expect(page.getByTestId('global-error-page-retry-button')).toBeVisible()
  })
})
