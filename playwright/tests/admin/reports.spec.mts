import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { randomBytes } from 'node:crypto'
import {
  createTestUser,
  insertTestPost,
  insertTestModerationReport,
  insertTestReportJudgement,
  setPostModerationContentSha256,
  setPostSpamDetectionResults,
  reviewTestModerationReports,
} from '../../../backend/test-helpers/index.mts'
import { loginAsTestUser as loginAsAdmin, loginAsUser } from '../../helpers/auth.mts'
import { openRadixDropdown, randomSuffix } from 'vouchington-tooling/playwright'

async function seedReportedPost(cleanup: AsyncDisposableStack, audience: 'staff' | 'member') {
  const suffix = randomSuffix()
  const reporter = await createTestUser({ username: `rpt-reporter-${suffix}` })
  const target = await createTestUser({ username: `rpt-target-${suffix}` })
  const postTitle = `Reported post ${suffix}`
  const postSlug = `rpt-post-${suffix}`
  const postId = await insertTestPost({
    title: postTitle,
    slug: postSlug,
    createdById: target.id,
    markdown: 'This post will be reported.',
  })
  const reportIds: string[] = []
  cleanup.defer(() => reviewTestModerationReports(reportIds))
  if (audience === 'staff') {
    // Seed the judged report last so the newest report shows the judgement.
    for (let index = 0; index < 2; index++) {
      const extraReporter = await createTestUser({ username: `rpt-extra-${suffix}-${index}` })
      reportIds.push(
        await insertTestModerationReport({
          reporterUserId: extraReporter.id,
          entityType: 'post',
          entityId: postId,
          reason: 'spam',
        }),
      )
    }
  }
  const reportId = await insertTestModerationReport({
    reporterUserId: reporter.id,
    entityType: 'post',
    entityId: postId,
    reason: 'spam',
  })
  reportIds.push(reportId)
  const post = { postTitle, postSlug, reporterId: reporter.id }
  if (audience === 'member') return post
  await insertTestReportJudgement({
    entityType: 'post',
    entityId: postId,
    triggeringReportId: reportId,
    recommendedAction: 'remove',
    publicResponse: 'This content was removed for violating our spam policy.',
    internalResponse: 'Spam pattern detected.',
  })
  return post
}

async function seedDuplicateCluster(cleanup: AsyncDisposableStack) {
  const suffix = randomSuffix()
  const hash = randomBytes(32)
  const owner = await createTestUser({ username: `rpt-dup-owner-${suffix}` })
  const reporter = await createTestUser({ username: `rpt-dup-reporter-${suffix}` })
  const reportIds: string[] = []
  cleanup.defer(() => reviewTestModerationReports(reportIds))
  for (let index = 0; index < 3; index++) {
    const duplicatePostId = await insertTestPost({
      title: `Duplicate cluster ${suffix} ${index}`,
      slug: `rpt-dup-${suffix}-${index}`,
      createdById: owner.id,
      markdown: 'Duplicate-cluster fixture body.',
    })
    await setPostModerationContentSha256(duplicatePostId, hash)
    await setPostSpamDetectionResults(duplicatePostId, [
      { signal: 'content_hash_duplicate', score: 1, flagged: true },
    ])
    reportIds.push(
      await insertTestModerationReport({
        reporterUserId: reporter.id,
        entityType: 'post',
        entityId: duplicatePostId,
        reason: 'spam',
      }),
    )
  }
  return `content-hash:${hash.toString('hex')}`
}

test.describe('Admin moderation reports', () => {
  test('shows removal confirmation for a seeded duplicate-post cluster', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const duplicateClusterId = await seedDuplicateCluster(cleanup)
    await loginAsAdmin(page)
    await navigateTo(page, '/reports')
    const cluster = page
      .getByTestId('report-duplicate-cluster-card')
      .and(page.locator(`[id="report-duplicate-cluster-${duplicateClusterId}"]`))
    const remove = cluster.getByTestId('report-duplicate-cluster-card-remove-all')
    await expect(remove).toBeVisible()
    await remove.click()
    await expect(page.getByTestId('report-duplicate-cluster-card-remove-posts')).toBeVisible()
  })

  test('admin sees pending reports page heading', async ({ page }) => {
    await loginAsAdmin(page)
    await navigateTo(page, '/reports')

    await expect(page.getByTestId('reports-heading')).toBeVisible()
  })

  test('admin sees the seeded report cluster with spam reason', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const reportedPost = await seedReportedPost(cleanup, 'staff')
    await loginAsAdmin(page)
    await navigateTo(page, '/reports')

    await expect(page.getByTestId('reports-cluster-list')).toBeVisible()

    const reportCluster = page
      .getByTestId('report-cluster-row')
      .filter({ hasText: reportedPost.postTitle })
    await expect(reportCluster).toBeVisible()
    await expect(reportCluster).toContainText('spam 3')
    await expect(reportCluster.getByTestId('report-cluster-card-toggle')).toBeVisible()
    await expect(reportCluster.getByTestId('report-cluster-open-admin')).toHaveAttribute(
      'href',
      `/discussion/${reportedPost.postSlug}`,
    )
    await expect(reportCluster.getByTestId('report-cluster-actions-review-loaded')).toBeVisible()
    await expect(reportCluster.getByTestId('report-cluster-actions-dismiss-loaded')).toBeVisible()
    await expect(reportCluster.getByTestId('report-cluster-actions-remove-target')).toBeVisible()
    await expect(
      reportCluster.getByTestId('report-cluster-detail-re-run-judgement').first(),
    ).toBeVisible()
  })

  test('admin must confirm before resolving or dismissing a whole cluster', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const reportedPost = await seedReportedPost(cleanup, 'staff')
    await loginAsAdmin(page)
    await navigateTo(page, '/reports')

    const reportCluster = page
      .getByTestId('report-cluster-row')
      .filter({ hasText: reportedPost.postTitle })
    await reportCluster.getByTestId('report-cluster-actions-review-loaded').click()
    await expect(page.getByTestId('report-cluster-actions-review-confirm')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('report-cluster-actions-review-confirm')).toBeHidden()

    await reportCluster.getByTestId('report-cluster-actions-dismiss-loaded').click()
    await expect(page.getByTestId('report-cluster-actions-dismiss-confirm')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('report-cluster-actions-dismiss-confirm')).toBeHidden()
  })

  test('staff can remove and restore the reported post from the cluster', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const reportedPost = await seedReportedPost(cleanup, 'staff')
    await loginAsAdmin(page)
    await navigateTo(page, '/reports')

    const reportCluster = page
      .getByTestId('report-cluster-row')
      .filter({ hasText: reportedPost.postTitle })
    const clearance = () =>
      page.waitForResponse(
        response =>
          response.url().includes('/clearances') && response.request().method() === 'POST',
      )

    await reportCluster.getByTestId('report-cluster-staff-remove-post').click()
    const removed = clearance()
    await page.getByTestId('report-cluster-staff-remove-post-confirm').click()
    expect((await removed).status()).toBe(200)

    await reportCluster.getByTestId('report-cluster-staff-restore-post').click()
    const restored = clearance()
    await page.getByTestId('report-cluster-staff-restore-post-confirm').click()
    expect((await restored).status()).toBe(200)
  })

  test('admin can see flat report sort controls and badges', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const reportedPost = await seedReportedPost(cleanup, 'staff')
    await loginAsAdmin(page)
    await navigateTo(page, '/reports')
    const individualReports = page.getByTestId('reports-individual-link')
    await expect(individualReports).toBeEnabled()
    await individualReports.click()
    await expect(page).toHaveURL(/[?&]cluster=none(?:&|$)/)

    const reportRow = page
      .getByTestId('report-row')
      .filter({ hasText: reportedPost.postTitle })
      .first()
    await expect(reportRow).toBeVisible()
    await expect(reportRow.getByTestId('admin-report-row-reviewed')).toBeVisible()
    await expect(reportRow.getByTestId('admin-report-row-dismiss')).toBeVisible()
    await expect(reportRow.getByTestId('admin-report-row-rerun-ai-judgement')).toBeVisible()
    await expect(reportRow.getByTestId('admin-reports-reason')).toHaveText('spam')
    await expect(reportRow.getByTestId('moderation-sla-badge')).toBeVisible()
    await expect(reportRow.getByTestId('moderation-report-count-badge')).toBeVisible()

    const sortTrigger = page.getByTestId('reports-sort-trigger')
    await expect(sortTrigger).toBeVisible()
    await openRadixDropdown(sortTrigger)
    await page.getByTestId('reports-sort-option-most-reported').click()
    await expect(page).toHaveURL(/[?&]sort=most_reported(?:&|$)/)
    await page.getByTestId('reports-grouped-link').click()
    await expect(page).toHaveURL(/\/reports\?sort=created_at_desc&cluster=entity$/)
    await expect(page.getByTestId('reports-cluster-list')).toBeVisible()
  })

  test('admin can use moderation report keyboard shortcuts', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const reportedPost = await seedReportedPost(cleanup, 'staff')
    await loginAsAdmin(page)
    await navigateTo(page, '/reports')

    await expect(page.getByTestId('reports-cluster-list')).toBeVisible()

    const reportCluster = page
      .getByTestId('report-cluster-row')
      .filter({ hasText: reportedPost.postTitle })
    await expect(reportCluster).toBeVisible()

    await page.keyboard.press('?')
    await expect(page.getByTestId('keyboard-shortcuts-title')).toHaveText('Moderation Shortcuts')
  })

  test('signed-in non-staff user is redirected from /reports to /my/reports keeping search params', async ({
    page,
  }) => {
    await using cleanup = new AsyncDisposableStack()
    const { reporterId } = await seedReportedPost(cleanup, 'member')
    await loginAsUser(page, reporterId)
    // ast-grep-ignore: playwright-no-query-string-navigation -- tests that /reports redirects non-staff users to /my/reports while preserving search params
    await navigateTo(page, '/reports?sort=created_at_asc')

    await expect(page).toHaveURL(/\/my\/reports\?sort=created_at_asc$/)
    await expect(page.getByTestId('reports-list')).toBeVisible()
    // Rows use the member-report-row marker (not admin report-row), without reporter identity
    const memberRows = page.getByTestId('member-report-row')
    await expect(memberRows.first()).toBeVisible()
    await expect(memberRows.first().getByTestId('report-reason')).toBeVisible()
  })

  test('signed-in user sees their submitted reports at /my/reports', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { reporterId } = await seedReportedPost(cleanup, 'member')
    await loginAsUser(page, reporterId)
    await navigateTo(page, '/my/reports')

    await expect(page.getByTestId('reports-list')).toBeVisible()
    await expect(page.getByTestId('reports-status-trigger')).toBeVisible()
    await expect(page.getByTestId('reports-grouped-link')).toHaveCount(0)
    await expect(page.getByTestId('member-report-row').first()).toBeVisible()
  })

  test('admin sees judgement chip on a report that has been judged and can open detail popover', async ({
    page,
  }) => {
    await using cleanup = new AsyncDisposableStack()
    const reportedPost = await seedReportedPost(cleanup, 'staff')
    await loginAsAdmin(page)
    await navigateTo(page, '/reports')

    await expect(page.getByTestId('reports-cluster-list')).toBeVisible()

    const reportCluster = page
      .getByTestId('report-cluster-row')
      .filter({ hasText: reportedPost.postTitle })
    await expect(reportCluster).toBeVisible()

    await expect(reportCluster.getByText('remove', { exact: true }).first()).toBeVisible()
    await expect(
      reportCluster.getByTestId('report-judgement-public-response').first(),
    ).toBeVisible()
    await expect(
      reportCluster.getByTestId('report-judgement-internal-response').first(),
    ).toBeVisible()
  })

  test('signed-out user is redirected to login from reports page', async ({ page }) => {
    await navigateTo(page, '/reports')
    await expect(page).toHaveURL(/\/login/)
  })
})
