import { test, expect } from '../../helpers/test.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { loseNextReply } from '../../helpers/lose-next-reply.mts'
import { insertTestList } from '../../../backend/test-helpers/index.mts'
test.use({
  allowErrorToasts: 'simulate lost response',
  expectedServerErrors: [{ pattern: /lists/, reason: 'Injected timeout after commit' }],
})

test('restoring Only you after a timeout revokes link access', async ({
  page,
  withMonitoredPage,
}) => {
  const owner = await withCleanUser(page)
  const list = await insertTestList({
    ownerUserId: owner.id,
    name: 'Train trips',
    visibility: 'private',
  })
  const path = `/list/${list.id}`
  await navigateTo(page, path)
  const url = `**/api/v1/lists/${list.id}`
  const save = async () => {
    const done = page.waitForResponse(
      r => r.url().endsWith(`/lists/${list.id}`) && r.request().method() === 'PATCH',
    )
    await page.getByTestId('list-form-submit').click()
    const r = await done
    return r.status()
  }
  await withMonitoredPage(async member => {
    await withCleanUser(member)
    await navigateTo(member, path)
    await expect(member.getByTestId('status-page-title')).toBeVisible()
    await page.getByTestId('list-edit').click()
    await page.getByRole('radio', { name: 'Anyone with the link' }).click()
    await loseNextReply(page, 'PATCH', url)
    expect(await save()).toBe(504)
    await reloadPage(member)
    await expect(member.getByTestId('list-name')).toHaveText('Train trips')
    const only = page.getByRole('radio', { name: 'Only you' })
    await only.click()
    await expect(only).toBeChecked()
    await page.getByTestId('list-form-name').fill('Private train trips')

    expect(await save()).toBe(200)
    await expect(page.getByTestId('list-form-dialog')).toHaveCount(0)
    await reloadPage(member)
    await expect(member.getByTestId('status-page-title')).toBeVisible()
  })
})
