import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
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
    const banReason = `E2E ban reason ${suffix}`
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: communitySlug,
      name: `Bans Page Test Community ${suffix}`,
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
    await reasonInput.pressSequentially(banReason)

    await page.getByTestId('community-ban-duration').click()
    await page.getByRole('listbox').getByRole('option', { name: '7 days' }).click()

    const banResponsePromise = page.waitForResponse(
      resp => resp.url().includes('/bans') && resp.request().method() === 'POST',
    )
    await page.getByTestId('community-ban-confirm').click()
    const banResponse = await banResponsePromise
    expect(banResponse.ok()).toBe(true)

    await loginAsUser(page, member.id)
    // ast-grep-ignore: playwright-no-mid-test-navigation -- switching from community owner to banned member persona to view and appeal the ban on /my/bans
    await navigateTo(page, '/my/bans')

    await expect(page.getByTestId('my-bans-page')).toBeVisible()
    await expect(page.getByTestId('my-bans-list')).toBeVisible()
    await expect(page.getByTestId('my-bans-load-more')).toBeHidden()

    const banItem = page.getByTestId('my-ban-item').first()
    await expect(banItem).toBeVisible()
    await expect(banItem.getByTestId('my-ban-date')).toBeVisible()
    await expect(banItem.getByTestId('my-ban-reason')).toContainText(banReason)
    await expect(banItem.getByTestId('my-ban-expires')).toBeVisible()
    await expect(banItem.getByRole('link', { name: communitySlug })).toBeVisible()

    await banItem.getByTestId('appeal-dialog-trigger').click()
    await expect(page.getByTestId('appeal-form')).toBeVisible()

    await page.getByRole('combobox').click()
    await page.getByRole('listbox').getByTestId('appeal-reason-option-incorrect_facts').click()
    await expect(page.getByRole('listbox')).toBeHidden()

    const statement = page.getByRole('textbox', { name: 'Statement' })
    await statement.click()
    await statement.pressSequentially('I was not violating the community rules when I was banned.')

    const submitButton = page.getByTestId('appeal-submit-button')
    await expect(submitButton).toBeEnabled()

    const appealResponsePromise = page.waitForResponse(
      resp => resp.url().includes('/api/v1/appeals') && resp.request().method() === 'POST',
    )
    await submitButton.click()
    const appealResponse = await appealResponsePromise
    expect(appealResponse.ok()).toBe(true)
    await expect(page.getByTestId('appeal-form')).toBeHidden()

    await page.getByTestId('settings-nav-moderation-tab').click()
    await page.getByTestId('settings-nav-dropdown-appeals').click()

    await expect(page).toHaveURL('/my/appeals')
    await expect(page.getByTestId('appeals-list')).toBeVisible()
    await expect(page.getByTestId('member-appeal-row').first()).toBeVisible()
  })

  test('owner bans a member without a reason; banned member sees "no reason" placeholder on /my/bans and clicks community link', async ({
    page,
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
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: communitySlug,
      name: `No Reason Ban Test ${suffix}`,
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

    await loginAsUser(page, member.id)
    // ast-grep-ignore: playwright-no-mid-test-navigation -- switching from community owner to banned member persona to verify reasonless ban display on /my/bans
    await navigateTo(page, '/my/bans')

    await expect(page.getByTestId('my-ban-no-reason').first()).toBeVisible()

    await page.getByRole('link', { name: communitySlug }).click()
    await expect(page).toHaveURL(`/communities/${communitySlug}`)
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
