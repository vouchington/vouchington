import { expect, test, type Page } from '../../helpers/test.mts'
import { createSiteModeratorUser, loginAsUser } from '../../helpers/auth.mts'
import { navigateTo, randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'

const REACT_OR_SCRIPT_ISSUE_PATTERN = /same key|unique "key"|script tag/i
const EXPECTED_404_RESOURCE_ERROR =
  /^Failed to load resource: the server responded with a status of 404\b/

function trackConsoleIssues(page: Page): string[] {
  const issues: string[] = []
  page.on('console', message => {
    const type = message.type()
    const text = message.text()
    if (type === 'error' && EXPECTED_404_RESOURCE_ERROR.test(text)) return
    if (type === 'error' || (type === 'warning' && REACT_OR_SCRIPT_ISSUE_PATTERN.test(text))) {
      issues.push(`[${type}] ${text}`)
    }
  })
  return issues
}

test.describe('Staff 404 titles and 404 console cleanliness', () => {
  test('non-staff member opening staff routes gets the generic 404 title without React key or script-tag console errors', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const owner = requireTestValue(
      await createTestUser({ username: `staff404-owner-${suffix}` }),
      'Failed to create community owner',
    )
    const member = requireTestValue(
      await createTestUser({ username: `staff404-member-${suffix}` }),
      'Failed to create member user',
    )
    const communitySlug = `staff404-comm-${suffix}`
    const community = await insertTestCommunity({
      createdById: owner.id,
      name: `Staff 404 Community ${suffix}`,
      slug: communitySlug,
    })
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
      insertTestCommunityMember({ communityId: community.id, userId: member.id, role: 'member' }),
    ])

    const consoleIssues = trackConsoleIssues(page)
    await loginAsUser(page, member.id)

    for (const staffPath of [
      '/copyright/review-queue',
      '/copyright/email-review',
      `/communities/${communitySlug}/settings/moderation`,
    ]) {
      await navigateTo(page, staffPath)
      await expect(page.getByTestId('status-page-title')).toBeVisible()
      await expect(page).toHaveTitle('Voucha')
    }

    expect(consoleIssues).toStrictEqual([])
  })

  test('site moderator without community role opening community moderation gets the generic 404 title', async ({
    page,
  }) => {
    const moderator = await createSiteModeratorUser()
    const consoleIssues = trackConsoleIssues(page)

    await loginAsUser(page, moderator.id)
    await navigateTo(page, '/communities/voucha-platform/settings/moderation')

    await expect(page.getByTestId('status-page-title')).toBeVisible()
    await expect(page).toHaveTitle('Voucha')
    expect(consoleIssues).toStrictEqual([])
  })

  test('generic 404 page renders with generic title and no React key or script-tag console errors', async ({
    page,
  }) => {
    const consoleIssues = trackConsoleIssues(page)
    await navigateTo(page, `/this-route-does-not-exist-moderation-${randomSuffix()}`)

    await expect(page.getByTestId('status-page-title')).toBeVisible()
    await expect(page).toHaveTitle('Voucha')
    expect(consoleIssues).toStrictEqual([])
  })
})
