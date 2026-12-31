import { randomSuffix } from '@vouchington/playwright'
import {
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestList,
  insertTestPost,
  insertTestCommunityListItem,
} from '../../../backend/test-helpers/index.mts'
import { insertTestCommunityPostReview } from '../../../backend/test-helpers/entities/community-post-reviews.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.use({ allowErrorToasts: 'Checks the hint after entering a display name instead of a slug.' })

test('community import explains the slug and copies the Posts list, excluding pin-only posts', async ({
  page,
}) => {
  const owner = await withCleanUser(page)
  const suffix = randomSuffix()
  const name = `Weekend Hiking ${suffix}`
  const slug = `mountain-walks-${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    name,
    slug,
    visibility: 'public',
  })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const pin = await insertTestPost({
    communityId: community.id,
    createdById: owner.id,
    markdown: 'Top route',
    title: `Featured route ${suffix}`,
    slug: `top-route-${suffix}`,
  })
  await insertTestCommunityPostReview({
    communityId: community.id,
    postId: pin,
    submittedById: owner.id,
  })
  const curated = await insertTestPost({
    createdById: owner.id,
    markdown: 'Regular route',
    title: `Curated route ${suffix}`,
    slug: `curated-${suffix}`,
  })
  await insertTestCommunityListItem({
    communityId: community.id,
    addedById: owner.id,
    entityId: curated,
    itemType: 'post',
  })
  const list = await insertTestList({ ownerUserId: owner.id, name: 'Personal recs' })
  await navigateTo(page, `/communities/${slug}/settings/pinned-posts`)
  await page.getByTestId('pinned-posts-manager-pin-post').click()
  await expect(page.getByTestId('pinned-posts-manager-remove-pin')).toHaveCount(1)
  await page.getByTestId('navbar').getByTestId('intent-switcher-trigger').click()
  await page.getByTestId('intent-switcher-item-lists').click()
  await page.getByTestId('my-list-item').filter({ hasText: list.name }).click()
  await page.getByTestId('list-import-community').click()
  const dialog = page.getByTestId('import-community-dialog')
  await expect(dialog).toContainText(
    'Enter the part after /communities/ in the community URL. This copies posts from the Posts list and recent items from the Sources list.',
  )
  const input = dialog.getByRole('textbox', { name: 'Community slug' })
  const submit = dialog.getByTestId('import-community-submit')
  await input.pressSequentially(name)
  await submit.click()
  await expect(
    page.getByText('Import failed. Check the community slug and try again.', { exact: true }),
  ).toBeVisible()
  await input.clear()
  await input.pressSequentially(slug)
  await submit.click()
  await expect(dialog).toBeHidden()
  await reloadPage(page)
  await expect(page.getByTestId('list-item')).toHaveCount(1)
  await expect(page.getByTestId('list-item')).toContainText(`Curated route ${suffix}`)
})
