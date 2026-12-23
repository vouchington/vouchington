import { assertNoA11yViolations, routeA11yRoutes } from '../../helpers/route-a11y.mts'
import { test } from '../../helpers/test.mts'

test.describe('Signed-out page accessibility', { tag: '@a11y' }, () => {
  for (const { pattern, path } of routeA11yRoutes('signed-out')) {
    test.describe(pattern, () => {
      test('has no axe violations', async ({ page }) => {
        await assertNoA11yViolations(page, { pattern, path }, 'signed-out')
      })
    })
  }
})
