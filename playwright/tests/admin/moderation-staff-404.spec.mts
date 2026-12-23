import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Page } from '../../helpers/test.mts'
import { createSiteModeratorUser, loginAsUser } from '../../helpers/auth.mts'
import { cookieOrigin } from '../../helpers/cookie-origin.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'

const REACT_OR_SCRIPT_ISSUE_PATTERN = /same key|unique "key"|script tag/i
const EXPECTED_404_RESOURCE_ERROR =
  /^Failed to load resource: the server responded with a status of 404\b/

function isExpectedDocumentUrl(
  url: string,
  expectedOrigin: string,
  expectedPaths: ReadonlySet<string>,
): boolean {
  try {
    const parsed = new URL(url)
    return parsed.origin === expectedOrigin && expectedPaths.has(parsed.pathname)
  } catch {
    return false
  }
}

function trackConsoleIssues(page: Page, expected404Paths: readonly string[]): string[] {
  const expectedOrigin = cookieOrigin()
  const expectedPaths = new Set(expected404Paths)
  const expectedDocument404Urls = new Set<string>()
  const issues: string[] = []

  page.on('response', response => {
    if (response.status() !== 404) return
    const resourceType = response.request().resourceType()
    const url = response.url()
    if (resourceType === 'document' && isExpectedDocumentUrl(url, expectedOrigin, expectedPaths)) {
      expectedDocument404Urls.add(url)
      return
    }
    issues.push(`[404 ${resourceType}] ${url}`)
  })

  page.on('console', message => {
    const type = message.type()
    const text = message.text()
    if (
      type === 'error' &&
      EXPECTED_404_RESOURCE_ERROR.test(text) &&
      expectedDocument404Urls.has(message.location().url)
    ) {
      return
    }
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

    const staffPaths = [
      '/copyright/review-queue',
      '/copyright/email-review',
      `/communities/${communitySlug}/settings/moderation`,
    ]
    const consoleIssues = trackConsoleIssues(page, staffPaths)
    await loginAsUser(page, member.id)

    for (const staffPath of staffPaths) {
      await navigateTo(page, staffPath)
      const statusTitle = page.getByTestId('status-page-title')
      await expect(statusTitle).toBeVisible()
      await expect(statusTitle).toContainText('Page not found')
      await expect(page).toHaveTitle('Vouchington')
    }

    expect(consoleIssues).toStrictEqual([])
  })

  test('site moderator without community role opening community moderation gets the generic 404 title', async ({
    page,
  }) => {
    const moderator = await createSiteModeratorUser()
    const communityModerationPath = '/communities/voucha-platform/settings/moderation'
    const consoleIssues = trackConsoleIssues(page, [communityModerationPath])

    await loginAsUser(page, moderator.id)
    await navigateTo(page, communityModerationPath)

    const statusTitle = page.getByTestId('status-page-title')
    await expect(statusTitle).toBeVisible()
    await expect(statusTitle).toContainText('Page not found')
    await expect(page).toHaveTitle('Vouchington')
    expect(consoleIssues).toStrictEqual([])
  })

  test('generic 404 page renders with generic title and no React key or script-tag console errors', async ({
    page,
  }) => {
    const missingPath = `/this-route-does-not-exist-moderation-${randomSuffix()}`
    const consoleIssues = trackConsoleIssues(page, [missingPath])
    await navigateTo(page, missingPath)

    const statusTitle = page.getByTestId('status-page-title')
    await expect(statusTitle).toBeVisible()
    await expect(statusTitle).toContainText('Page not found')
    await expect(page).toHaveTitle('Vouchington')
    expect(consoleIssues).toStrictEqual([])
  })
})
