import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { loginAsAdmin, loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUserWithAge,
  getTestCommunityMember,
  insertTestCommunityMember,
  insertTestCommunity,
  CONTRIBUTING_USER_AGE_MS,
} from '../../../backend/test-helpers/index.mts'
import { TEST_USER_ID } from '../../../integration-tests/web/helpers/constants.mts'

let COMMUNITY_SLUG = ''
let COMMUNITY_NAME = ''
let COMMUNITY_ID = ''
let MODERATOR_USER_ID = ''

const createCommunityFixture = () => {
  const suffix = randomSuffix()
  return {
    slug: `pw-settings-playwright-${suffix}`,
    name: `PW Settings Playwright ${suffix}`,
  }
}

test.describe('Community Settings', () => {
  test.beforeAll(async ({ withMonitoredPage }) => {
    protectPlaywrightHookTimeouts(test.info())
    const fixture = createCommunityFixture()
    COMMUNITY_NAME = fixture.name
    COMMUNITY_SLUG = fixture.slug

    await withMonitoredPage(async page => {
      await loginAsAdmin(page)
      const res = await apiRequest(page, 'POST', '/api/v1/communities', {
        name: COMMUNITY_NAME,
        slug: COMMUNITY_SLUG,
      })
      if (res.status() !== 409 && !res.ok()) {
        throw new Error(`Failed to create community: ${res.status()}`)
      }
      const communityResponse =
        res.status() === 409
          ? await apiRequest(page, 'GET', `/api/v1/communities/${COMMUNITY_SLUG}`)
          : res
      if (!communityResponse.ok()) {
        throw new Error(`Failed to load community: ${communityResponse.status()}`)
      }
      const data = (await communityResponse.json()) as { community?: { id: string } }
      const communityId = data.community?.id ?? null
      if (!communityId) throw new Error('Failed to create or look up test community')
      COMMUNITY_ID = communityId
    })

    // Community creation already makes the admin the owner; only insert when it did not.
    if (!(await getTestCommunityMember(COMMUNITY_ID, TEST_USER_ID))) {
      await insertTestCommunityMember({
        communityId: COMMUNITY_ID,
        userId: TEST_USER_ID,
        role: 'owner',
      })
    }

    const moderator = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    if (!moderator) throw new Error('Failed to create moderator test user')
    MODERATOR_USER_ID = moderator.id
    await insertTestCommunityMember({
      communityId: COMMUNITY_ID,
      userId: MODERATOR_USER_ID,
      role: 'moderator',
    })
  })

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page)
    await navigateTo(page, `/communities/${COMMUNITY_SLUG}/settings`)
  })

  test('settings page has heading', async ({ page }) => {
    await expect(page.getByTestId('community-settings-heading')).toBeVisible()
  })

  test('shows community name input with current name', async ({ page }) => {
    await expect(page.getByTestId('community-settings-name-input')).toHaveValue(COMMUNITY_NAME)
  })

  test('shows slug input', async ({ page }) => {
    await expect(page.getByTestId('community-settings-slug-input')).toHaveValue(COMMUNITY_SLUG)
  })

  test('updates member roster privacy setting', async ({ page }) => {
    await page.getByTestId('community-settings-member-roster-visibility-select').click()
    await page.getByTestId('community-settings-member-roster-visibility-option-moderators').click()
    await expect(
      page.getByTestId('community-settings-member-roster-visibility-select'),
    ).toContainText('moderators')
    await page.getByTestId('community-settings-save-button').click()
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Settings saved successfully.' }),
    ).toBeVisible()
  })

  test('a rename in an older tab keeps the community private', async ({
    page,
    withMonitoredPage,
  }) => {
    const { slug, name } = createCommunityFixture()
    const created = await apiRequest(page, 'POST', '/api/v1/communities', { name, slug })
    expect(created.ok()).toBe(true)
    const path = `/communities/${slug}/settings`
    await navigateTo(page, path)
    await expect(page.getByTestId('community-settings-visibility-select')).toContainText('Public')

    await withMonitoredPage(async newer => {
      await loginAsAdmin(newer)
      await navigateTo(newer, path)
      await newer.getByTestId('community-settings-visibility-select').click()
      await newer.getByTestId('community-settings-visibility-option-private').click()
      await newer.getByTestId('community-settings-save-button').click()
      await expect(
        newer.locator('[data-sonner-toast]').filter({ hasText: 'Settings saved successfully.' }),
      ).toBeVisible()
    })

    await page.getByTestId('community-settings-name-input').fill(`${name} renamed`)
    await page.getByTestId('community-settings-save-button').click()
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Settings saved successfully.' }),
    ).toBeVisible()
    await expect(page.getByTestId('community-settings-visibility-select')).toContainText('Private')
    await reloadPage(page)
    await expect(page.getByTestId('community-settings-name-input')).toHaveValue(`${name} renamed`)
    await expect(page.getByTestId('community-settings-visibility-select')).toContainText('Private')
  })

  test('shows Danger Zone with Archive Community button', async ({ page }) => {
    await expect(page.getByTestId('community-danger-zone-heading')).toBeVisible()
    await expect(page.getByTestId('community-archive-button')).toBeVisible()
  })

  test('archive button shows Confirm Archive on first click', async ({ page }) => {
    await page.getByTestId('community-archive-button').click()
    await expect(page.getByTestId('community-archive-button')).toHaveText('Confirm Archive')
  })

  test('moderation page has heading', async ({ page }) => {
    await navigateTo(page, `/communities/${COMMUNITY_SLUG}/settings/moderation`)
    await expect(page.getByTestId('community-moderation-heading')).toBeVisible()
    await expect(
      page.getByTestId('community-post-type-settings-form-save-post-types'),
    ).toBeVisible()
  })

  test('moderation page exposes community AI agent toggles', async ({ page }) => {
    await navigateTo(page, `/communities/${COMMUNITY_SLUG}/settings/moderation`)
    await expect(page.getByTestId('community-ai-agents-panel')).toBeVisible()
    await expect(page.getByTestId('community-ai-agent-row').first()).toBeVisible()
    await expect(
      page
        .getByTestId('community-ai-agent-toggle')
        .and(page.locator('[data-agent-slug="self-promotion"]')),
    ).toBeVisible()
    await expect(
      page
        .getByTestId('community-ai-agent-toggle')
        .and(page.locator('[data-agent-slug="marketplace"]')),
    ).toBeVisible()
    await expect(page.getByTestId('community-ai-agent-toggle')).toHaveCount(6)
    await expect(page.getByTestId('community-ai-agent-entitlement-reason')).toHaveCount(0)
    await expect(page.getByTestId('community-ai-agent-always-on-badge')).toHaveCount(0)
  })

  test('applications page has heading', async ({ page }) => {
    await navigateTo(page, `/communities/${COMMUNITY_SLUG}/settings/applications`)
    await expect(page.getByTestId('community-applications-heading')).toBeVisible()
  })

  test('invites page has heading', async ({ page }) => {
    await navigateTo(page, `/communities/${COMMUNITY_SLUG}/settings/invites`)
    await expect(page.getByTestId('community-invites-heading')).toBeVisible()
  })

  test('invites page shows invite form', async ({ page }) => {
    await navigateTo(page, `/communities/${COMMUNITY_SLUG}/settings/invites`)
    await expect(page.getByTestId('community-invites-email-input')).toBeVisible()
    await expect(page.getByTestId('community-invites-send-button')).toBeVisible()
  })

  test('owner sees both Settings and Moderation tabs', async ({ page }) => {
    await navigateTo(page, `/communities/${COMMUNITY_SLUG}`)
    await expect(page.getByTestId('community-nav-moderation')).toBeVisible()
    await expect(page.getByTestId('community-nav-settings')).toBeVisible()
  })

  test.describe('moderator nav', () => {
    test('Settings tab is not rendered for moderator', async ({ page }) => {
      await loginAsUser(page, MODERATOR_USER_ID)
      await navigateTo(page, `/communities/${COMMUNITY_SLUG}`)
      await expect(page.getByTestId('community-nav-moderation')).toBeVisible()
      await expect(page.getByTestId('community-nav-settings')).not.toBeAttached()
    })

    test('direct nav to /settings redirects moderator to moderation page', async ({ page }) => {
      await loginAsUser(page, MODERATOR_USER_ID)
      await navigateTo(page, `/communities/${COMMUNITY_SLUG}/settings`)
      await expect(page.getByTestId('community-moderation-heading')).toBeVisible()
    })
  })
})

async function createDraftFixture(page: Page) {
  const owner = await withCleanUser(page)
  const { slug, name } = createCommunityFixture()
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug,
    name,
    visibility: 'public',
  })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const path = `/communities/${slug}/settings`
  const newSlug = `new-${randomSuffix()}`
  const newPath = `/communities/${newSlug}/settings`
  const endpoint = `/api/v1/communities/${community.id}`
  return { owner, path, name, newPath, newSlug, endpoint }
}

test('a draft survives a change to the community slug in another browser', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, path, name, newPath, newSlug } = await createDraftFixture(page)
  await navigateTo(page, path)
  const field = page.getByTestId('community-settings-name-input')
  await expect(field).toBeEnabled()
  await field.clear()
  await field.pressSequentially(`${name} renamed`)
  await expect(field).toHaveValue(`${name} renamed`)
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    await navigateTo(other, path)
    const slugField = other.getByTestId('community-settings-slug-input')
    await expect(slugField).toBeEnabled()
    await slugField.clear()
    await slugField.pressSequentially(newSlug)
    await other.getByTestId('community-settings-save-button').click()
    await expect(other).toHaveURL(newPath)
  })

  await page.getByTestId('community-settings-save-button').click()
  await expect(page).toHaveURL(newPath)
  await reloadPage(page)
  await expect(field).toHaveValue(`${name} renamed`)
  await expect(page.getByTestId('community-settings-slug-input')).toHaveValue(newSlug)
})

test('Keep editing preserves a draft after another session restores and renames the community', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, path, endpoint, newPath, newSlug } = await createDraftFixture(page)
  expect((await apiRequest(page, 'PATCH', endpoint, { archive: true })).ok()).toBe(true)
  await navigateTo(page, path)
  const field = page.getByTestId('community-settings-name-input')
  await expect(field).toBeEnabled()
  await field.clear()
  await field.pressSequentially('Draft after restore')
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    expect((await apiRequest(other, 'PATCH', endpoint, { archive: false })).ok()).toBe(true)
    expect((await apiRequest(other, 'PATCH', endpoint, { slug: newSlug })).ok()).toBe(true)
  })
  await page.getByRole('button', { name: 'Restore Community' }).click()
  await page.getByRole('button', { name: 'Confirm Restore' }).click()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expect(field).toHaveValue('Draft after restore')
  await expect(page.getByRole('button', { name: 'Archive Community' })).toBeEnabled()
  await page.getByTestId('community-settings-save-button').click()
  await expect(page).toHaveURL(newPath)
  await reloadPage(page)
  await expect(field).toHaveValue('Draft after restore')
})
