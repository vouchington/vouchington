import { insertTestList } from '../../../backend/test-helpers/index.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test.use({ locale: 'pt' })

test('Portuguese import instructions identify the Publicações and Fontes lists', async ({
  page,
}) => {
  const user = await withCleanUser(page)
  const list = await insertTestList({ ownerUserId: user.id, name: 'Trilhas' })
  await navigateTo(page, `/list/${list.id}`)
  await page.getByTestId('list-import-community').click()
  const dialog = page.getByTestId('import-community-dialog')
  await expect(dialog).toContainText('lista Publicações')
  await expect(dialog).toContainText('lista Fontes')
})
