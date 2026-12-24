import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'

test.describe('Identity page dividers', () => {
  test('a divider only separates two rendered sections', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/my/identity')
    await expect(page.getByTestId('passkeys-heading')).toBeVisible()

    // Sections that render nothing (an unconfigured OAuth provider, a disabled fediverse) must not
    // leave their divider behind, whatever this environment configures.
    const sequence = await page.getByRole('main').evaluate(main =>
      [...main.querySelectorAll('[data-pw="separator"], h1, h2')]
        .filter(element => element.checkVisibility() && !element.closest('aside'))
        // The profile form is one section with its own subheadings, directly under the title.
        .filter(element => !element.getAttribute('data-pw')?.startsWith('identity-'))
        .map(element => (element.matches('[data-pw="separator"]') ? 'divider' : 'heading')),
    )

    // The title, then each rendered section behind exactly one divider.
    expect(sequence.join(' ')).toMatch(/^heading( divider heading){5,}$/)
  })
})
