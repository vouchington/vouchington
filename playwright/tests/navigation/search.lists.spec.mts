import { randomSuffix } from '@vouchington/playwright'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import { insertTestList } from '../../../backend/test-helpers/entities/lists.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test('opens a public list found in the top bar without signing in', async ({ page }) => {
  const name = `Harbor travel cards ${randomSuffix()}`
  const owner = await createTestUser()
  const list = await insertTestList({ ownerUserId: owner.id, name, visibility: 'public' })

  await navigateTo(page, '/')
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByTestId('search-input').fill(name)
  await page.getByTestId('search-tab-lists').click()

  await page.getByTestId('search-group-lists').getByText(name).click()

  await expect(page).toHaveURL(`/list/${list.id}`)
})
