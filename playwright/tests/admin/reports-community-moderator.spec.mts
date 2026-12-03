import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPost,
  insertTestModerationReport,
  reviewPendingTestModerationReportsByReporterUsernamePrefixes,
} from '../../../backend/test-helpers/index.mts'
import { loginAsTestUser as loginAsAdmin } from '../../helpers/auth.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'

let ownerPostTitle = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  await reviewPendingTestModerationReportsByReporterUsernamePrefixes(['rpt-cm-reporter-'])
  const suffix = randomSuffix()
  const owner = await createTestUser({ username: `rpt-cm-owner-${suffix}` })
  const reporter = await createTestUser({ username: `rpt-cm-reporter-${suffix}` })
  if (!owner || !reporter) throw new Error('Failed to create community-owner users')
  const community = await insertTestCommunity({
    createdById: owner.id,
    name: `Rpt Owner Community ${suffix}`,
    slug: `rpt-cm-community-${suffix}`,
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: owner.id,
    role: 'owner',
  })
  ownerPostTitle = `Owner reported post ${suffix}`
  const ownerPostId = await insertTestPost({
    title: ownerPostTitle,
    slug: `rpt-cm-post-${suffix}`,
    createdById: owner.id,
    communityId: community.id,
    markdown: 'The community owner wrote this post.',
  })
  await insertTestModerationReport({
    reporterUserId: reporter.id,
    entityType: 'post',
    entityId: ownerPostId,
    reason: 'spam',
    createdAt: new Date(Date.UTC(2804, 0, 2)),
  })
})

test('badges the cluster and offers the moderator filter', async ({ page }) => {
  await loginAsAdmin(page)
  await navigateTo(page, '/reports')

  const cluster = page.getByTestId('report-cluster-row').filter({ hasText: ownerPostTitle })
  await expect(cluster.getByTestId('report-cluster-about-community-moderator')).toBeVisible()
  await expect(page.getByTestId('reports-about-community-moderator-filter')).toBeVisible()
})
