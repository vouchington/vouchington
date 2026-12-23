import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import {
  assertNoA11yViolations,
  routeA11yRoutes,
  signedInRouteGroup,
} from '../../helpers/route-a11y.mts'
import { test } from '../../helpers/test.mts'

const routes = routeA11yRoutes('administrator').filter(
  ({ pattern }) => signedInRouteGroup(pattern) === 'personal',
)

test.describe('Settings, feed and message page accessibility', { tag: '@a11y' }, () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  for (const { pattern, path } of routes) {
    test.describe(pattern, () => {
      test('has no axe violations', async ({ page }) => {
        await assertNoA11yViolations(page, { pattern, path }, 'administrator')
      })
    })
  }
})
