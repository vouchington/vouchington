import { navigateTo } from '../../helpers/hydration.mts'
import { applyFilterMenu, openFilterMenu } from '../../helpers/list-filters.mts'
import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'

import { insertTestCommunity } from '../../../backend/test-helpers/entities/communities.mts'

test('community news filters retain the genuine community and expose matching selection', async ({
  page,
}) => {
  const user = await withCleanUser(page)
  const community = await insertTestCommunity({ createdById: user.id })
  const slug = community.slug
  await navigateTo(page, `/communities/${slug}/news/sources`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(community.name)
  await expect(page.getByTestId('empty-state-title')).toHaveText('No news yet')
  const filter = page.getByRole('combobox', { name: 'News type' })
  await openFilterMenu(page)
  await expect(filter).toContainText('Sources')

  await filter.click()
  await page.getByRole('option', { name: 'Topics', exact: true }).click()
  await expect(filter).toContainText('Topics')
  await expect(page).toHaveURL(`/communities/${slug}/news/sources`)
  await applyFilterMenu(page)
  await expect(page).toHaveURL(`/communities/${slug}/news/topics`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(community.name)
  await expect(page.getByTestId('empty-state-title')).toHaveText('No news yet')
  await openFilterMenu(page)
  await expect(filter).toContainText('Topics')
})
