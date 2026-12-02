import { expect, test } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { createCopyrightCaseFixture } from '../../helpers/create-copyright-case-fixture.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

test('a restricted notice links the poster to the hosted material and appeal route', async ({
  page,
}) => {
  const fixture = await createCopyrightCaseFixture()
  await loginAsUser(page, fixture.poster.id)
  await navigateTo(page, '/copyright/notices')

  const caseLink = page
    .getByRole('link')
    .and(page.locator(`[href="/copyright/notices/${fixture.noticeId}"]`))
  await expect(caseLink).toBeVisible()
  await caseLink.click()

  await expect(page).toHaveURL(new RegExp(`/copyright/notices/${fixture.noticeId}$`))
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Copyright notice')

  const hostedUseUrl = page.getByTestId('copyright-notice-hosted-use-url')
  await expect(hostedUseUrl).toBeVisible()
  await expect(hostedUseUrl).toHaveAttribute(
    'href',
    /^https:\/\/voucha\.ai\/discussion\/copyright-material-/,
  )

  await page.getByRole('link', { name: 'Appeal', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/copyright/notices/${fixture.noticeId}/appeal$`))
  await expect(page.getByTestId('copyright-appeal-form-submit')).toBeAttached()
})
