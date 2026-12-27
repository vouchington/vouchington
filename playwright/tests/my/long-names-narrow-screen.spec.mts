import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Locator } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import { createTestApiKey } from '../../../backend/test-helpers/api-keys.mts'
import { createTestDirectConversation } from '../../../backend/test-helpers/entities/conversations.mts'

/** Page width alone would also pass if the name were cut to one line, which hides its end. */
function nameLayout(name: Locator) {
  return name.evaluate(element => ({
    isCut: element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight,
    takesSeveralLines:
      element.clientHeight > 1.5 * Number.parseFloat(getComputedStyle(element).lineHeight),
  }))
}

test.describe('Long names on a narrow phone', () => {
  test('a long API key label wraps before and after it is revoked', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    const user = await withCleanUser(page)
    // A label has no spaces here, so only the page's own styles can break it.
    const label = `${'w'.repeat(80)}-${randomSuffix()}`
    await createTestApiKey(user.id, 'rss', label, ['rss:read'])
    await navigateTo(page, '/my/api-keys')

    const active = page.getByTestId('api-key-active-row')
    await expect
      .poll(() => nameLayout(active.getByText(label, { exact: true })))
      .toStrictEqual({
        isCut: false,
        takesSeveralLines: true,
      })
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)

    const revoke = active.getByTestId('api-key-revoke-start')
    await expect(revoke).toBeEnabled()
    await revoke.click()
    await active.getByTestId('api-key-revoke-confirm').click()
    const revoked = page.getByTestId('api-key-revoked-row')
    await expect
      .poll(() => nameLayout(revoked.getByText(label, { exact: true })))
      .toStrictEqual({
        isCut: false,
        takesSeveralLines: true,
      })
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
    await expect
      .poll(() => nameLayout(conversation.getByText(username, { exact: true })))
      .toStrictEqual({
        isCut: false,
        takesSeveralLines: true,
      })
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)

    await expect(conversation).toBeEnabled()
    await conversation.click()
    const participant = page.getByTestId('participant-item').filter({ hasText: username })
    const remove = participant.getByTestId('remove-participant-button')
    await expect(remove).toBeVisible()
    await expect
      .poll(() => nameLayout(participant.getByText(`@${username}`, { exact: true })))
      .toStrictEqual({
        isCut: false,
        takesSeveralLines: true,
      })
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
