import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'

test.beforeAll(() => {
  protectPlaywrightHookTimeouts(test.info())
})

test.describe('My Bans — /my/bans page', () => {
  test('owner bans a member with reason and 7-day duration; banned member sees ban on /my/bans, files an appeal, and verifies it on /my/appeals', async ({
    page,
    withMonitoredPage,
  }) => {
    const suffix = randomSuffix()

    const owner = requireTestValue(
      await createTestUser({ username: `bans-page-owner-${suffix}` }),
      'Failed to create owner',
    )
    const member = requireTestValue(
      await createTestUser({ username: `bans-page-member-${suffix}` }),
      'Failed to create member',
    )

    const communitySlug = `bans-page-test-${suffix}`
    const communityName = `Bans Page Test Community ${suffix}`
    const banReason = `E2E ban reason ${suffix}`
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: communitySlug,
      name: communityName,
      visibility: 'public',
    })

    await insertTestCommunityMember({
      communityId: community.id,
      userId: owner.id,
      role: 'owner',
    })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: member.id,
      role: 'member',
    })

    await loginAsUser(page, owner.id)
    await navigateTo(page, `/communities/${communitySlug}/members`)

    const banButton = page.getByTestId('community-ban-button').first()
    await expect(banButton).toBeVisible()
    await banButton.click()

    const reasonInput = page.getByTestId('community-ban-reason')
    await expect(reasonInput).toBeVisible()
    const audience = 'The banned member and moderators can see this reason.'
    await expect(reasonInput).toHaveAccessibleDescription(audience)
    await reasonInput.pressSequentially(banReason)
    await expect(page.getByText(audience, { exact: true })).toBeVisible()

    await page.getByTestId('community-ban-duration').click()
    await page.getByRole('listbox').getByRole('option', { name: '7 days' }).click()

    const banResponsePromise = page.waitForResponse(
      resp => resp.url().includes('/bans') && resp.request().method() === 'POST',
    )
    await page.getByTestId('community-ban-confirm').click()
    const banResponse = await banResponsePromise
    expect(banResponse.ok()).toBe(true)

    await withMonitoredPage(async memberPage => {
      await loginAsUser(memberPage, member.id)
      await navigateTo(memberPage, '/my/bans')

      await expect(memberPage.getByTestId('my-bans-page')).toBeVisible()
      await expect(memberPage.getByTestId('my-bans-list')).toBeVisible()
      await expect(memberPage.getByTestId('my-bans-load-more')).toBeHidden()

      const banItem = memberPage.getByTestId('my-ban-item').first()
      await expect(banItem).toBeVisible()
      await expect(banItem.getByTestId('my-ban-date')).toBeVisible()
      await expect(banItem.getByTestId('my-ban-reason')).toContainText(banReason)
      await expect(banItem.getByTestId('my-ban-expires')).toBeVisible()
      await expect(banItem.getByRole('link', { name: communityName })).toBeVisible()

      await banItem.getByTestId('appeal-dialog-trigger').click()
      await expect(memberPage.getByTestId('appeal-form')).toBeVisible()

      await memberPage.getByRole('combobox').click()
      await memberPage
        .getByRole('listbox')
        .getByTestId('appeal-reason-option-incorrect_facts')
        .click()
      await expect(memberPage.getByRole('listbox')).toBeHidden()

      const statement = memberPage.getByRole('textbox', { name: 'Statement' })
      await statement.click()
      await statement.pressSequentially(
        'I was not violating the community rules when I was banned.',
      )

      const submitButton = memberPage.getByTestId('appeal-submit-button')
      await expect(submitButton).toBeEnabled()

      const appealResponsePromise = memberPage.waitForResponse(
        resp => resp.url().includes('/api/v1/appeals') && resp.request().method() === 'POST',
      )
      await submitButton.click()
      const appealResponse = await appealResponsePromise
      expect(appealResponse.ok()).toBe(true)
      await expect(memberPage.getByTestId('appeal-form')).toBeHidden()

      await memberPage.getByTestId('settings-nav-moderation-tab').click()
      await memberPage.getByTestId('settings-nav-dropdown-appeals').click()

      await expect(memberPage).toHaveURL('/my/appeals')
      await expect(memberPage.getByTestId('appeals-list')).toBeVisible()
      await expect(memberPage.getByTestId('member-appeal-row').first()).toBeVisible()
    })
  })

  test('owner bans a member without a reason; banned member sees "no reason" placeholder on /my/bans and clicks community link', async ({
    page,
    withMonitoredPage,
  }) => {
    const suffix = randomSuffix()

    const owner = requireTestValue(
      await createTestUser({ username: `bans-noreason-owner-${suffix}` }),
      'Failed to create owner',
    )
    const member = requireTestValue(
      await createTestUser({ username: `bans-noreason-user-${suffix}` }),
      'Failed to create user',
    )

    const communitySlug = `bans-noreason-${suffix}`
    const communityName = `No Reason Ban Test ${suffix}`
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: communitySlug,
      name: communityName,
      visibility: 'public',
    })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: owner.id,
      role: 'owner',
    })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: member.id,
      role: 'member',
    })

    await loginAsUser(page, owner.id)
    await navigateTo(page, `/communities/${communitySlug}/members`)

    const banButton = page.getByTestId('community-ban-button').first()
    await expect(banButton).toBeVisible()
    await banButton.click()

    await expect(page.getByTestId('community-ban-confirm')).toBeVisible()
    const banResponsePromise = page.waitForResponse(
      resp => resp.url().includes('/bans') && resp.request().method() === 'POST',
    )
    await page.getByTestId('community-ban-confirm').click()
    const banResponse = await banResponsePromise
    expect(banResponse.ok()).toBe(true)

    await withMonitoredPage(async memberPage => {
      await loginAsUser(memberPage, member.id)
      await navigateTo(memberPage, '/my/bans')

      await expect(memberPage.getByTestId('my-ban-no-reason').first()).toBeVisible()

      await memberPage.getByRole('link', { name: communityName }).click()
      await expect(memberPage).toHaveURL(`/communities/${communitySlug}`)
    })
  })

  test('clean user navigates via Moderation settings menu to /my/bans and sees empty state', async ({
    page,
  }) => {
    const cleanUser = requireTestValue(await createTestUser(), 'Failed to create clean user')

    await loginAsUser(page, cleanUser.id)
    await navigateTo(page, '/my/account-status')

    await expect(page.getByTestId('my-account-status-page')).toBeVisible()

    await page.getByTestId('settings-nav-moderation-tab').click()
    await page.getByTestId('settings-nav-dropdown-bans').click()

    await expect(page).toHaveURL('/my/bans')
    await expect(page.getByTestId('my-bans-empty')).toBeVisible()
  })
})
