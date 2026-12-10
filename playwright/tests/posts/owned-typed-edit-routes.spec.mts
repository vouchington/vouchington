import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Page } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { createTestPost } from '../../../backend/test-helpers/entities/create-test-entities.mts'

async function openPostEditFromDetail(page: Page) {
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
}

test.describe('Owned typed post edit routes', () => {
  test('experience cancel discards the hydrated edit without changing the real post', async ({
    page,
  }) => {
    const user = await withCleanUser(page)
    const title = `Owned experience ${randomSuffix()}`
    const post = await createTestPost({ user, title, post_type: 'experience' })
    const postIdentifier = post.slug ?? post.id
    await navigateTo(page, `/experience/${post.id}`)
    await expect(page.getByTestId('post-detail-heading')).toContainText(title)
    await openPostEditFromDetail(page)
    await expect(page).toHaveURL(`/experience/${postIdentifier}/edit`)
    await expect(page.getByTestId('edit-post-page-heading')).toHaveText('Edit Experience')
    const input = page.getByTestId('post-form-title-input')
    await expect(input).toHaveValue(title)
    await input.press('ControlOrMeta+A')
    await input.pressSequentially(`${title} discarded edit`)
    await expect(input).toHaveValue(`${title} discarded edit`)
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.getByTestId('post-detail-heading')).toContainText(title)
    await openPostEditFromDetail(page)
    await expect(page).toHaveURL(`/experience/${postIdentifier}/edit`)
    await expect(page.getByTestId('edit-post-page-heading')).toHaveText('Edit Experience')
    await expect(input).toHaveValue(title)
  })

  test('review cancel discards the hydrated edit without changing the real post', async ({
    page,
  }) => {
    const user = await withCleanUser(page)
    const title = `Owned review ${randomSuffix()}`
    const post = await createTestPost({ user, title, post_type: 'review' })
    const postIdentifier = post.slug ?? post.id
    await navigateTo(page, `/review/${post.id}`)
    await expect(page.getByTestId('post-detail-heading')).toContainText(title)
    await openPostEditFromDetail(page)
    await expect(page).toHaveURL(`/review/${postIdentifier}/edit`)
    await expect(page.getByTestId('edit-post-page-heading')).toHaveText('Edit Review')
    const input = page.getByTestId('post-form-title-input')
    await expect(input).toHaveValue(title)
    await input.press('ControlOrMeta+A')
    await input.pressSequentially(`${title} discarded edit`)
    await expect(input).toHaveValue(`${title} discarded edit`)
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.getByTestId('post-detail-heading')).toContainText(title)
    await openPostEditFromDetail(page)
    await expect(page).toHaveURL(`/review/${postIdentifier}/edit`)
    await expect(page.getByTestId('edit-post-page-heading')).toHaveText('Edit Review')
    await expect(input).toHaveValue(title)
  })
})
