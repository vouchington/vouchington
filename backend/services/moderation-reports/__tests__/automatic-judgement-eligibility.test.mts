import { describe, expect, it } from 'vitest'
import { getMinUuidv7ForDate } from '@vouchington/uuid-v7'
import {
  createTestUser,
  deleteTestPost,
  insertTestCommunity,
  insertTestModerationReport,
  insertTestPost,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { moderationAiConfig } from '@services/moderation-ai-config'
import { listModerationReports } from '../get.mts'
import { listClusteredModerationReports } from '../clustered.mts'
import { listRedactedModerationReports } from '../redaction.mts'

describe('automatic report judgement eligibility', () => {
  it('reports current community AI eligibility in both staff lists without exposing it to members', async () => {
    const owner = await createTestUser()
    const reporter = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    const communityPostId = await insertTestPost({
      createdById: owner.id,
      communityId: community.id,
      title: `Community AI ${crypto.randomUUID()}`,
      slug: `community-ai-${crypto.randomUUID()}`,
      markdown: 'Community post',
    })
    const platformPostId = await insertTestPost({
      createdById: owner.id,
      title: `Platform AI ${crypto.randomUUID()}`,
      slug: `platform-ai-${crypto.randomUUID()}`,
      markdown: 'Platform post',
    })
    const createdAt = new Date(Date.now() + 60_000)
    const upperBound = new Date(createdAt.getTime() + 1000)
    const beforeCursor = {
      id: getMinUuidv7ForDate(upperBound),
      createdAt: upperBound.toISOString(),
    }
    const communityReportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: communityPostId,
      createdAt,
    })
    const platformReportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: platformPostId,
      createdAt,
    })
    const listFlat = () =>
      listModerationReports({ limit: 100, sort: 'created_at_desc', beforeCursor })
    const listClustered = () =>
      listClusteredModerationReports({
        limit: 100,
        sort: 'created_at_desc',
        cursorScope: crypto.randomUUID(),
        beforeCursor: { ...beforeCursor, entityType: 'post' },
      })
    const restore = overrideDynamicConfigFieldsForTest(moderationAiConfig, {
      community_judgement_enabled: false,
    })
    try {
      const flatDisabled = await listFlat()
      expect(flatDisabled.reports.find(report => report.id === communityReportId)).toMatchObject({
        automatic_judgement_enabled: false,
      })
      expect(flatDisabled.reports.find(report => report.id === platformReportId)).toMatchObject({
        automatic_judgement_enabled: true,
      })
      const clusteredDisabled = await listClustered()
      expect(
        clusteredDisabled.results
          .flatMap(cluster => cluster.reports)
          .find(report => report.id === communityReportId),
      ).toMatchObject({ automatic_judgement_enabled: false })

      const restoreEnabled = overrideDynamicConfigFieldsForTest(moderationAiConfig, {
        community_judgement_enabled: true,
      })
      try {
        const flatEnabled = await listFlat()
        expect(flatEnabled.reports.find(report => report.id === communityReportId)).toMatchObject({
          automatic_judgement_enabled: true,
        })
        const clusteredEnabled = await listClustered()
        expect(
          clusteredEnabled.results
            .flatMap(cluster => cluster.reports)
            .find(report => report.id === communityReportId),
        ).toMatchObject({ automatic_judgement_enabled: true })

        const redacted = await listRedactedModerationReports({
          limit: 100,
          sort: 'created_at_desc',
          beforeCursor,
        })
        expect(redacted.reports.find(report => report.id === communityReportId)).not.toHaveProperty(
          'automatic_judgement_enabled',
        )

        await deleteTestPost(platformPostId)
        const unavailable = await listFlat()
        expect(unavailable.reports.find(report => report.id === platformReportId)).toMatchObject({
          target_available: false,
          automatic_judgement_enabled: false,
        })
      } finally {
        restoreEnabled()
      }
    } finally {
      restore()
    }
  })
})
