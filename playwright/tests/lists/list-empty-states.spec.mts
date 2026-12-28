import { insertTestList } from '../../../backend/test-helpers/index.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test.use({ locale: 'es' })

test('empty list filters name the media in Spanish', async ({ page }) => {
  const user = await withCleanUser(page)
  const list = await insertTestList({ ownerUserId: user.id, name: 'Viajes' })
  await navigateTo(page, `/list/${list.id}`)
  const empty = page.getByTestId('list-empty')
  await expect(empty).toHaveText('Esta lista está vacía.')
  await page.getByTestId('list-tab-reading').click()
  await expect(empty).toHaveText('Aún no hay artículos')
  await page.getByTestId('list-tab-watch').click()
  await expect(empty).toHaveText('Aún no hay videos')
  await page.getByTestId('list-tab-listen').click()
  await expect(empty).toHaveText('Aún no hay episodios de pódcast')
})
