import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Page } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { submitPostReportViaDialog } from '../../helpers/report-post-dialog.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPost,
  reviewPendingTestModerationReportsByPostSlugPrefixes,
} from '../../../backend/test-helpers/index.mts'

const POST_SLUG_PREFIX = 'comm-rpt-loop-post-'
const REACT_OR_SCRIPT_ISSUE_PATTERN = /same key|unique "key"|script tag/i

interface CommunityReportFixture {
  communitySlug: string
  ownerId: string
  postId: string
  postSlug: string
  postTitle: string
  reporterId: string
}

async function createCommunityReportFixture(): Promise<CommunityReportFixture> {
  const suffix = randomSuffix()
  const owner = requireTestValue(
    await createTestUser({ username: `crl-owner-${suffix}` }),
    'Failed to create community owner',
  )
  const author = requireTestValue(
    await createTestUser({ username: `crl-author-${suffix}` }),
    'Failed to create community post author',
  )
  const reporter = requireTestValue(
    await createTestUser({ username: `crl-reporter-${suffix}` }),
    'Failed to create community report member',
  )

  const communitySlug = `comm-rpt-loop-${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    name: `Community Report Loop ${suffix}`,
    slug: communitySlug,
  })
  await Promise.all([
    insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
    insertTestCommunityMember({ communityId: community.id, userId: author.id, role: 'member' }),
    insertTestCommunityMember({ communityId: community.id, userId: reporter.id, role: 'member' }),
  ])

  const postSlug = `${POST_SLUG_PREFIX}${suffix}`
  const postTitle = `Community reported post ${suffix}`
  const postId = await insertTestPost({
    title: postTitle,
    slug: postSlug,
    createdById: author.id,
    communityId: community.id,
    markdown: 'Post body for the community moderation report loop.',
  })
  await insertTestCommunityPostReview({
    communityId: community.id,
    postId,
    submittedById: author.id,
  })

  return {
    communitySlug,
    ownerId: owner.id,
    postId,
    postSlug,
    postTitle,
    reporterId: reporter.id,
  }
}

function trackReactAndScriptConsoleIssues(page: Page): string[] {
  const issues: string[] = []
  page.on('console', message => {
    const type = message.type()
    const text = message.text()
    if (type === 'error' || (type === 'warning' && REACT_OR_SCRIPT_ISSUE_PATTERN.test(text))) {
      issues.push(`[${type}] ${text}`)
    }
  })
  return issues
}

test.describe('Community moderation report loop', () => {
  test('member reports a post and owner dismisses it with feedback and clean console', async ({
    page,
  }) => {
    const fixture = await createCommunityReportFixture()
    try {
      await loginAsUser(page, fixture.reporterId)
      const submitted = await submitPostReportViaDialog(page, fixture.postSlug, 'spam')
      expect(submitted.status).toBe(201)
      await expect(submitted.dialog.getByTestId('report-success-message')).toBeVisible()

      const consoleIssues = trackReactAndScriptConsoleIssues(page)
      await loginAsUser(page, fixture.ownerId)
      await navigateTo(page, `/communities/${fixture.communitySlug}/settings/moderation`)

      await expect(page.getByTestId('community-moderation-heading')).toBeVisible()
      await expect(page.getByTestId('mod-queue-reports')).toBeVisible()

      const reportCard = page
        .getByTestId('mod-queue-report-card')
        .filter({ hasText: fixture.postTitle })
      await expect(reportCard).toBeVisible()

      const dismissButton = reportCard.getByTestId('mod-queue-reports-dismiss')
      await expect(dismissButton).toBeEnabled()
      const dismissed = page.waitForResponse(
        response =>
          response.url().includes(`/api/v1/communities/${fixture.communitySlug}/reports/`) &&
          response.request().method() === 'PATCH',
      )
      await dismissButton.click()
      expect((await dismissed).status()).toBe(200)

      await expect(reportCard).toBeHidden()
      await expect(
        page.locator('[data-sonner-toast]').filter({ hasText: 'Report dismissed' }),
      ).toBeVisible()
      expect(consoleIssues).toStrictEqual([])

      await loginAsUser(page, fixture.reporterId)
      // ast-grep-ignore: playwright-no-mid-test-navigation -- switching from community owner to reporter persona to verify the outcome on their own reports page
      await navigateTo(page, '/my/reports')
      const reporterRow = page
        .getByTestId('member-report-row')
        .filter({ hasText: fixture.postTitle })
      await expect(reporterRow).toBeVisible()
      await expect(reporterRow).toContainText('dismissed')
    } finally {
      await reviewPendingTestModerationReportsByPostSlugPrefixes([fixture.postSlug])
    }
  })

  test('member reports a post and owner removes it with confirmation and feedback', async ({
    page,
  }) => {
    const fixture = await createCommunityReportFixture()
    try {
      await loginAsUser(page, fixture.reporterId)
      const submitted = await submitPostReportViaDialog(page, fixture.postSlug, 'harassment')
      expect(submitted.status).toBe(201)
      await expect(submitted.dialog.getByTestId('report-success-message')).toBeVisible()

      await loginAsUser(page, fixture.ownerId)
      await navigateTo(page, `/communities/${fixture.communitySlug}/settings/moderation`)

      const reportCard = page
        .getByTestId('mod-queue-report-card')
        .filter({ hasText: fixture.postTitle })
      await expect(reportCard).toBeVisible()

      const removeButton = reportCard.getByTestId('mod-queue-reports-remove')
      await expect(removeButton).toBeEnabled()
      await removeButton.click()

      const confirmButton = page.getByTestId('mod-queue-reports-remove-confirm')
      await expect(confirmButton).toBeVisible()
      await expect(confirmButton).toBeEnabled()

      const unpublishResponse = page.waitForResponse(
        response =>
          response
            .url()
            .includes(`/api/v1/communities/${fixture.communitySlug}/posts/${fixture.postId}`) &&
          response.request().method() === 'PATCH',
      )
      const resolveResponse = page.waitForResponse(
        response =>
          response.url().includes(`/api/v1/communities/${fixture.communitySlug}/reports/`) &&
          response.request().method() === 'PATCH',
      )
      await confirmButton.click()
      expect((await unpublishResponse).ok()).toBe(true)
      expect((await resolveResponse).ok()).toBe(true)

      await expect(reportCard).toBeHidden()
      await expect(
        page.locator('[data-sonner-toast]').filter({ hasText: 'Content removed' }),
      ).toBeVisible()

      await loginAsUser(page, fixture.reporterId)
      // ast-grep-ignore: playwright-no-mid-test-navigation -- switching from community owner to member persona to verify the removed post returns 404
      await navigateTo(page, `/discussion/${fixture.postSlug}`)
      await expect(page.getByTestId('status-page-title')).toContainText('Page not found')
    } finally {
      await reviewPendingTestModerationReportsByPostSlugPrefixes([fixture.postSlug])
    }
  })
})
