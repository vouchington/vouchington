import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import { createTestApiKey } from '../../../backend/test-helpers/api-keys.mts'
import { createTestDirectConversation } from '../../../backend/test-helpers/entities/conversations.mts'

test.describe('Long names on a narrow phone', () => {
  test('a long API key label wraps before and after it is revoked', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    const user = await withCleanUser(page)
    // A label has no spaces here, so only the page's own styles can break it.
    const label = `${'w'.repeat(80)}-${randomSuffix()}`
    await createTestApiKey(user.id, 'rss', label, ['rss:read'])
    await navigateTo(page, '/my/api-keys')

    const active = page.getByTestId('api-key-active-row')
    await expect(active).toContainText(label)
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)

    const revoke = active.getByTestId('api-key-revoke-start')
    await expect(revoke).toBeEnabled()
    await revoke.click()
    await active.getByTestId('api-key-revoke-confirm').click()
    await expect(page.getByTestId('api-key-revoked-row')).toContainText(label)
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)
  })

  test('a long username wraps in the inbox and leaves its Remove button on screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    const user = await withCleanUser(page)
    const username = `${'w'.repeat(38)}${randomSuffix()}`.slice(0, 50)
    const other = requireTestValue(await createTestUser({ username }), 'other participant')
    await createTestDirectConversation({ user1Id: user.id, user2Id: other.id })
    await navigateTo(page, '/messages')

    const conversation = page.getByTestId('messages-inbox-item')
    await expect(conversation).toContainText(username)
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)

    await expect(conversation).toBeEnabled()
    await conversation.click()
    const remove = page
      .getByTestId('participant-item')
      .filter({ hasText: username })
      .getByTestId('remove-participant-button')
    await expect(remove).toBeVisible()
    // The panel clips what does not fit, so page width would not show a lost button. Scrolling to
    // the button first would drag it back into view, which a person cannot do.
    await expect
      .poll(async () => {
        const box = await remove.boundingBox()
        return box ? box.x + box.width : Number.POSITIVE_INFINITY
      })
      .toBeLessThanOrEqual(320)
  })
})
