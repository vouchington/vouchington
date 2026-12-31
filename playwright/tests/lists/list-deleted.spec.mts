import { insertTestList } from '../../../backend/test-helpers/index.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.use({
  locale: 'es',
  allowErrorToasts: 'Checks recovery instructions after another session deletes the list.',
})

test('a deleted list keeps the draft and explains how to recover it in Spanish', async ({
  page,
  withMonitoredPage,
}) => {
  const owner = await withCleanUser(page)
  const list = await insertTestList({ ownerUserId: owner.id, name: 'Hiking' })
  const path = `/list/${list.id}`
  await navigateTo(page, path)
  await page.getByTestId('list-edit').click()
  const draft = page.getByTestId('list-form-description')
  await draft.pressSequentially('Late draft')
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    await navigateTo(other, path)
    await other.getByTestId('list-delete').click()
    await other.getByTestId('list-delete-confirm').click()
    await expect(other.getByTestId('my-lists-empty')).toBeVisible()
  })
  await page.getByTestId('list-form-submit').click()
  await expect(
    page.getByText(
      'Esta entrada ya no está disponible. Copia tus cambios antes de recargar la página.',
      { exact: true },
    ),
  ).toBeVisible()
  await expect(draft).toBeEditable()
  await expect(draft).toHaveValue('Late draft')
})
