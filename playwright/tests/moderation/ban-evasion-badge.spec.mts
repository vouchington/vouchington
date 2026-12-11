import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Page } from '../../helpers/test.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  setTestBanEvasionFlag,
  insertTestSystemModerationReport,
  getTestActiveCommunityBan,
  deleteTestCommunity,
  softDeleteUser,
} from '../../../backend/test-helpers/index.mts'
import { deleteTestModerationReports } from '../../../backend/test-helpers/entities/moderation-report-clusters.mts'
import { loginAsAdmin, loginAsUser, createSiteModeratorUser } from '../../helpers/auth.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'

const seededFlatReportsUrl = '/reports?cluster=none&sort=created_at_desc&limit=100'
const seededReportCreatedAt = new Date(Date.UTC(9999, 11, 31, 23, 59, 59, 999))

async function seedBanEvasionReport(cleanup: AsyncDisposableStack) {
  const suffix = randomSuffix()
  const source = await createTestUser({ username: `ban-source-${suffix}` })
  cleanup.defer(() => softDeleteUser(source.id))

  const suspect = await createTestUser({ username: `ban-suspect-${suffix}` })
  cleanup.defer(() => softDeleteUser(suspect.id))

  const communitySlug = `ban-evasion-test-${suffix}`
  const community = await insertTestCommunity({
    createdById: source.id,
    visibility: 'public',
    slug: communitySlug,
  })
  cleanup.defer(() => deleteTestCommunity({ communityId: community.id, deletedById: source.id }))
  await insertTestCommunityMember({ communityId: community.id, userId: source.id, role: 'owner' })
  await insertTestCommunityMember({ communityId: community.id, userId: suspect.id })

  await setTestBanEvasionFlag({
    communityId: community.id,
    userId: suspect.id,
    sourceUserId: source.id,
    score: 0.85,
  })

  const reportId = await insertTestSystemModerationReport(
    'user',
    suspect.id,
    `Suspected ban evasion ban-evasion-badge ${suffix}`,
    seededReportCreatedAt,
    community.id,
  )

  cleanup.defer(() => deleteTestModerationReports([reportId]))

  return { communitySlug, reportId, communityId: community.id, suspectId: suspect.id }
}

function reportRowFor(page: Page, reportId: string) {
  return page
    .getByTestId('report-row')
    .and(page.locator(`[data-moderation-queue-key="${reportId}"]`))
}

test.describe('Ban-evasion badge in admin reports queue', () => {
  test('admin sees ban-evasion badge on flagged user report', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { reportId } = await seedBanEvasionReport(cleanup)
    await loginAsAdmin(page)
    await navigateTo(page, seededFlatReportsUrl)

    await expect(page.getByTestId('reports-list')).toBeVisible()

    const reportRow = reportRowFor(page, reportId)
    await expect(reportRow).toBeVisible()
    await expect(reportRow.getByTestId('ban-evasion-badge')).toBeVisible()
  })

  test('admin can open ban-evasion detail popover', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { reportId, communitySlug } = await seedBanEvasionReport(cleanup)
    await loginAsAdmin(page)
    await navigateTo(page, seededFlatReportsUrl)

    await expect(page.getByTestId('reports-list')).toBeVisible()

    const reportRow = reportRowFor(page, reportId)
    await expect(reportRow).toBeVisible()
    await reportRow.getByTestId('ban-evasion-badge').click()

    await expect(page.getByTestId('ban-evasion-detail')).toBeVisible()
    await expect(page.getByTestId('ban-evasion-detail')).toContainText('Suspected ban evasion')
    await expect(page.getByTestId('ban-evasion-detail')).toContainText(communitySlug)
  })

  test('admin sees confirm and dismiss ban-evasion buttons', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { reportId } = await seedBanEvasionReport(cleanup)
    await loginAsAdmin(page)
    await navigateTo(page, seededFlatReportsUrl)

    await expect(page.getByTestId('reports-list')).toBeVisible()

    const reportRow = reportRowFor(page, reportId)
    await expect(reportRow).toBeVisible()
    await expect(reportRow.getByTestId('ban-evasion-confirm')).toBeVisible()
    await expect(reportRow.getByTestId('ban-evasion-dismiss')).toBeVisible()
  })

  test('admin can dismiss the ban-evasion flag', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { reportId } = await seedBanEvasionReport(cleanup)
    await loginAsAdmin(page)
    await navigateTo(page, seededFlatReportsUrl)

    await expect(page.getByTestId('reports-list')).toBeVisible()

    const reportRow = reportRowFor(page, reportId)
    await expect(reportRow).toBeVisible()
    const dismissBtn = reportRow.getByTestId('ban-evasion-dismiss')
    await expect(dismissBtn).toBeVisible()
    await dismissBtn.click()

    // After dismiss, the specific report row disappears from the pending queue.
    await expect(reportRow).toBeHidden()
  })
})

test.describe('Ban-evasion badge — Site Moderator', () => {
  test('site moderator sees ban-evasion controls on /reports', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { reportId } = await seedBanEvasionReport(cleanup)
    const moderator = await createSiteModeratorUser()
    cleanup.defer(() => softDeleteUser(moderator.id))
    await loginAsUser(page, moderator.id)
    await navigateTo(page, seededFlatReportsUrl)

    await expect(page.getByTestId('reports-list')).toBeVisible()

    const reportRow = reportRowFor(page, reportId)
    await expect(reportRow).toBeVisible()
    await expect(reportRow.getByTestId('ban-evasion-badge')).toBeVisible()
    await expect(reportRow.getByTestId('ban-evasion-confirm')).toBeVisible()
    await expect(reportRow.getByTestId('ban-evasion-dismiss')).toBeVisible()
  })

  test('site moderator can dismiss the ban-evasion flag', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { reportId } = await seedBanEvasionReport(cleanup)
    const moderator = await createSiteModeratorUser()
    cleanup.defer(() => softDeleteUser(moderator.id))
    await loginAsUser(page, moderator.id)
    await navigateTo(page, seededFlatReportsUrl)

    await expect(page.getByTestId('reports-list')).toBeVisible()

    const reportRow = reportRowFor(page, reportId)
    await expect(reportRow).toBeVisible()
    await reportRow.getByTestId('ban-evasion-dismiss').click()

    await expect(reportRow).toBeHidden()
  })
})

test.describe('Ban-evasion badge — SA confirm', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('admin can confirm ban-evasion flag and ban is created', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { reportId, communityId, suspectId } = await seedBanEvasionReport(cleanup)
    await navigateTo(page, seededFlatReportsUrl)

    await expect(page.getByTestId('reports-list')).toBeVisible()

    const reportRow = reportRowFor(page, reportId)
    await expect(reportRow).toBeVisible()

    const confirmBtn = reportRow.getByTestId('ban-evasion-confirm')
    await expect(confirmBtn).toBeVisible()

    const confirmResponse = page.waitForResponse(
      resp => resp.url().includes('/ban-evasion') && resp.request().method() === 'POST',
    )
    await confirmBtn.click()
    await confirmResponse

    // Verify the ban was created in the database
    const ban = await getTestActiveCommunityBan(communityId, suspectId)
    expect(ban).not.toBeNull()
  })
})
