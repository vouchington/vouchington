import { randomSuffix } from '@vouchington/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { A11Y_PAGE_SEEDERS } from '../../helpers/route-a11y-seeders.mts'
import { assertNoA11yViolations } from '../../helpers/route-a11y.mts'
import { SEEDED_A11Y_PATTERNS } from '../../helpers/route-sweep/index.mts'
import { test } from '../../helpers/test.mts'

test.describe('Accessibility of pages with a record of their own', { tag: '@a11y' }, () => {
  for (const pattern of SEEDED_A11Y_PATTERNS) {
    test.describe(pattern, () => {
      test('has no axe violations', async ({ page }) => {
        await using cleanup = new AsyncDisposableStack()
        const username = `pw-a11y-admin-${randomSuffix()}`
        const { id } = await withCleanUser(page, { username, administrator: true })
        const path = await A11Y_PAGE_SEEDERS[pattern]({ page, admin: { id, username }, cleanup })
        await assertNoA11yViolations(page, { pattern, path }, 'administrator')
      })
    })
  }
})
