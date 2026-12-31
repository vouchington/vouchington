import { insertTestProfileLink } from '../../../backend/test-helpers/entities/profile-links.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test.use({ locale: 'es', allowErrorToasts: 'The stale order is rejected after a deletion' })

test('a rejected profile link order keeps the Spanish draft and explains how to recover', async ({
  page,
  withMonitoredPage,
}) => {
  const user = await withCleanUser(page)
  for (const [sortOrder, name] of ['One', 'Two', 'Three'].entries()) {
    await insertTestProfileLink(user.id, { name, sortOrder })
  }
  await navigateTo(page, '/my/profile')
  const move = page.getByTestId('profile-link-row-move-up')
  await expect(move).toHaveCount(3)
  const order = () =>
    page.waitForResponse(
      res =>
        res.url().endsWith('/my/profile/links/order') &&
        res.request().method() === 'PUT' &&
        res.status() !== 403,
    )
  const moved = order()
  await move.last().click()
  expect((await moved).ok()).toBe(true)
  await reloadPage(page)
  const labels = page.getByText(/^(One|Two|Three)$/)
  await expect(labels).toHaveText(['One', 'Three', 'Two'])
  await withMonitoredPage(async other => {
    await loginAsUser(other, user.id)
    await navigateTo(other, '/my/profile')
    const remove = other.getByTestId('profile-link-row-delete')
    await expect(remove).toHaveCount(3)
    await remove.first().click()
    await expect(remove).toHaveCount(2)
  })
  await page.getByTestId('profile-links-add-link').click()
  const draft = page.locator('input[name=url]')
  await draft.pressSequentially('https://www.python.org/draft')
  const rejected = order()
  await move.last().click()
  expect((await rejected).status()).toBe(400)
  await expect(
    page.getByText(
      'Esta página cambió en otro lugar. Copia tus cambios y vuelve a cargarla antes de guardar de nuevo.',
    ),
  ).toBeVisible()
  await expect(labels).toHaveText(['One', 'Three', 'Two'])
  await expect(draft).toHaveValue('https://www.python.org/draft')
})
