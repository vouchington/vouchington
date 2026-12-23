import AxeBuilder from '@axe-core/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

const TOAST = '[data-sonner-toast]'

test.describe('Accessibility of toasts', { tag: '@a11y' }, () => {
  test.use({ allowErrorToasts: 'Shows the same toast as every kind, errors included' })

  for (const theme of ['light', 'dark']) {
    test.describe(theme, () => {
      test('every kind is readable', async ({ page }) => {
        await withCleanUser(page)
        await page.addInitScript(value => localStorage.setItem('theme', value), theme)
        // A first visit saves the browser's timezone and confirms it with a toast.
        await navigateTo(page, '/my/notification-settings')
        const toast = page.locator(TOAST)
        await expect(toast).toBeVisible()
        await toast.hover()
        await page.addStyleTag({ content: `${TOAST} { transition: none !important; }` })

        for (const type of ['success', 'info', 'warning', 'error']) {
          await toast.evaluate((element, value) => element.setAttribute('data-type', value), type)
          const { passes, violations } = await new AxeBuilder({ page })
            .include(TOAST)
            .withRules(['color-contrast'])
            .analyze()
          expect(violations, `${type} toast`).toStrictEqual([])
          expect(passes, `${type} toast was measured`).toHaveLength(1)
        }
      })
    })
  }
})
