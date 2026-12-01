import { expect, test, type Page } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import {
  navigateTo,
  randomSuffix,
  requireTestValue,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'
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

async function reportPostViaDialog(
  page: Page,
  postSlug: string,
  reasonTestId: 'report-reason-spam' | 'report-reason-harassment',
): Promise<void> {
  await navigateTo(page, `/discussion/${postSlug}`)
  await waitForBelowFoldHydration(page)

  const overflowTrigger = page.getByTestId('post-detail-overflow-trigger')
  await expect(overflowTrigger).toBeVisible()
  await expect(overflowTrigger).toBeEnabled()
  await overflowTrigger.click()

  const reportMenuItem = page.getByTestId('report-menu-item')
  await expect(reportMenuItem).toBeVisible()
  await reportMenuItem.click()

  const dialog = page.getByTestId('report-dialog')
  await expect(dialog).toBeVisible()

  const reasonRadio = dialog.getByTestId(reasonTestId)
  await expect(reasonRadio).toBeVisible()
  await reasonRadio.click()

  const submitButton = dialog.getByTestId('report-submit')
  await expect(submitButton).toBeEnabled()
  const reportCreated = page.waitForResponse(
    response =>
      response.url().includes('/api/v1/reports') && response.request().method() === 'POST',
  )
  await submitButton.click()
  expect((await reportCreated).status()).toBe(201)
  await expect(dialog.getByTestId('report-success-message')).toBeVisible()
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
  test('member reports a post, owner dismisses with feedback and clean console, and reporter sees dismissed outcome', async ({
    page,
  }) => {
    const fixture = await createCommunityReportFixture()
    try {
      await loginAsUser(page, fixture.reporterId)
      await reportPostViaDialog(page, fixture.postSlug, 'report-reason-spam')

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

      // Default /my/reports currently only queries status=pending with no status filter UI
      // (tracked in #7101); verify the resolved outcome via the status query parameter.
      await loginAsUser(page, fixture.reporterId)
      await navigateTo(page, '/my/reports?status=dismissed&sort=created_at_desc')

      const outcomeRow = page
        .getByTestId('member-report-row')
        .filter({ hasText: fixture.postTitle })
      await expect(outcomeRow).toBeVisible()
      await expect(outcomeRow.getByTestId('member-report-status')).toHaveText('dismissed')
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
      await reportPostViaDialog(page, fixture.postSlug, 'report-reason-harassment')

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
      await navigateTo(page, `/discussion/${fixture.postSlug}`)
      await expect(page.getByTestId('status-page-title')).toBeVisible()
    } finally {
      await reviewPendingTestModerationReportsByPostSlugPrefixes([fixture.postSlug])
    }
  })
})
