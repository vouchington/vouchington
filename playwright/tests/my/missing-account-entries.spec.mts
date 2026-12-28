import { randomSuffix } from '@vouchington/playwright'
import { insertTestCard } from '../../../backend/test-helpers/entities/cards.mts'
import { createIndividualCard } from '../../../backend/services/individuals-households/individuals/cards.mts'
import { withCleanUser, loginAsUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.use({ locale: 'es', allowErrorToasts: 'The entry was removed in another session' })

test('a missing card keeps its draft and explains how to recover it', async ({
  page,
  withMonitoredPage,
}) => {
  const user = await withCleanUser(page)
  const id = await insertTestCard({ createdById: user.id, name: `Viaje ${randomSuffix()}` })
  await createIndividualCard(user, user, id)
  await navigateTo(page, '/my/cards')
  await page.getByTestId('cards-row-edit-button').click()
  const note = page.getByLabel('Nota', { exact: true })
  await note.fill('Cambios')
  await withMonitoredPage(async other => {
    await loginAsUser(other, user.id)
    await navigateTo(other, '/my/cards')
    await other.getByTestId('card-row-remove').click()
    const removed = other.waitForResponse(
      r => r.url().includes('/api/v1/my/cards/') && r.request().method() === 'DELETE' && r.ok(),
    )
    await other.getByTestId('card-row-confirm').click()
    await removed
  })
  await page.getByTestId('cards-edit-save-button').click()
  await expect(
    page.getByText(
      'Esta entrada ya no está disponible. Copia tus cambios antes de recargar la página.',
    ),
  ).toBeVisible()
  await expect(note).toHaveValue('Cambios')
  await expect(note).toBeEnabled()
  // The kept draft makes the browser ask before the reload drops it.
  // The shared fixture dismisses every dialog and fails the test, so drop its listener here.
  page.context().removeAllListeners('dialog')
  const asked = page.waitForEvent('dialog')
  const reloaded = reloadPage(page)
  const dialog = await asked
  expect(dialog.type()).toBe('beforeunload')
  await dialog.accept()
  await reloaded
  await expect(page.getByTestId('cards-row-name')).toHaveCount(0)
})

test('a deleted profile link shows the same recovery message', async ({
  page,
  withMonitoredPage,
}) => {
  const user = await withCleanUser(page)
  await navigateTo(page, '/my/profile')
  await page.getByTestId('profile-links-add-link').click()
  const url = page.getByLabel('URL', { exact: true })
  await url.fill(`https://www.python.org/pw-${randomSuffix()}`)
  await page.getByTestId('profile-link-form-submit').click()
  await page.getByTestId('profile-link-row-edit').click()
  const draft = `https://www.python.org/nuevo-${randomSuffix()}`
  await url.fill(draft)
  await withMonitoredPage(async other => {
    await loginAsUser(other, user.id)
    await navigateTo(other, '/my/profile')
    await other.getByTestId('profile-link-row-delete').click()
    await expect(other.getByTestId('profile-link-row-edit')).toHaveCount(0)
  })
  await page.getByTestId('profile-link-form-submit').click()
  await expect(
    page.getByText(
      'Esta entrada ya no está disponible. Copia tus cambios antes de recargar la página.',
    ),
  ).toBeVisible()
  await expect(url).toHaveValue(draft)
})
