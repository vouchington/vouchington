import { expect, test, type Page } from '../../helpers/test.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { createTestLandingPage } from '../../../backend/test-helpers/entities/landing-pages.mts'
import { loseNextReply } from '../../helpers/lose-next-reply.mts'
test.use({
  allowErrorToasts: 'simulate lost response',
  expectedServerErrors: [{ pattern: /landing-pages/, reason: 'Simulate timeout' }],
})
for (const [scenario, key, other, initial] of [
  ['restore a title after a lost reply', 'Title', 'Subtitle', 'Itinerary'],
  ['clear the subtitle after a lost reply', 'Subtitle', 'Title', ''],
] as const)
  test(scenario, async ({ page, withMonitoredPage }) => {
    const user = await withCleanUser(page)
    const { slug, landingPageId } = await createTestLandingPage(user.id, 'Itinerary')
    const path = `/my/landing-page/${slug}`
    const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
    const url = `**/api/v1/my/landing-pages/${landingPageId}`
    const save = async () => {
      const done = page.waitForResponse(url)
      await page.getByTestId('page-forms-save-page-details').click()
      const r = await done
      await expect(field(page, key)).toBeEnabled()
      return r.status()
    }
    await navigateTo(page, path)
    await withMonitoredPage(async second => {
      await loginAsUser(second, user.id)
      await navigateTo(second, path)
      await expect(field(second, key)).toHaveValue(initial)
      await field(page, key).fill('Withdrawn text')
      await loseNextReply(page, 'PATCH', url)
      expect(await save()).toBe(504)
      await reloadPage(second)
      await expect(field(second, key)).toHaveValue('Withdrawn text')
      await field(page, key).fill(initial)
      await field(page, other).fill('Summer routes')
      expect(await save()).toBe(200)
      await reloadPage(second)
      await expect(field(second, other)).toHaveValue('Summer routes')
      await expect(field(second, key)).toHaveValue(initial)
    })
  })
