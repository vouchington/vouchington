import { insertTestPost } from '../../../backend/test-helpers/index.mts'
import { randomSuffix } from '@vouchington/playwright'
import { expect, test } from '../../helpers/test.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { loseNextReply } from '../../helpers/lose-next-reply.mts'

test.use({
  allowErrorToasts: 'The first update commits but the browser receives a timeout.',
  expectedServerErrors: [{ pattern: /\/api\/v1\/posts\//, reason: 'Simulated gateway timeout' }],
})
const title = 'post-form-title-input'
const body = 'post-form-content-textarea'
for (const [field, changed, other, original] of [
  ['restore the original title after a lost reply', title, body, 'Travel plans'],
  ['restore the original body after a lost reply', body, title, 'First body'],
] as const) {
  test(field, async ({ page, withMonitoredPage }) => {
    const owner = await withCleanUser(page)
    const slug = `recover-${randomSuffix()}`
    const id = await insertTestPost({
      slug,
      title: 'Travel plans',
      markdown: 'First body',
      postType: 'discussion',
      createdById: owner.id,
    })
    const path = `/discussion/${slug}/edit`
    await navigateTo(page, path)
    const submit = page.getByTestId('post-form-submit')
    await page.getByTestId(changed).fill('Temporary wording')
    const url = `**/api/v1/posts/${id}`
    await loseNextReply(page, 'PATCH', url)
    const timedOut = page.waitForResponse(url)
    await submit.click()
    expect((await timedOut).status()).toBe(504)
    await expect(submit).toBeEnabled()
    await withMonitoredPage(async second => {
      await loginAsUser(second, owner.id)
      await navigateTo(second, path)
      await expect(second.getByTestId(changed)).toHaveValue('Temporary wording')
      await page.getByTestId(changed).fill(original)
      await page.getByTestId(other).fill('Summer routes')
      await submit.click()
      await expect(page.getByTestId('post-detail-heading')).toBeVisible()
      await reloadPage(second)
      await expect(second.getByTestId(changed)).toHaveValue(original)
      await expect(second.getByTestId(other)).toHaveValue('Summer routes')
    })
  })
}
