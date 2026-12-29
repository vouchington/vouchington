import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as ses from '@modules/aws/ses'
import { createTestUser, claimCurrentModerationSummaryForTest } from '@voucha/test-helpers'
import {
  softDeleteUser,
  suspendTestUser,
  unsuspendTestUser,
} from '@voucha/test-helpers/entities/users-lifecycle'
import {
  createTestModerationEmailFooter,
  createTestNotificationEmailFooter,
  moderationSummaryVariableDefaults,
  processTestModerationSummaryEmail as processSendCommunityModerationSummaryEmail,
} from '@voucha/test-helpers/moderation-summary-collection'
import {
  claimEngagementEmailSend,
  isEngagementEmailsEnabled,
} from '@services/users/engagement-emails'
import { updateUserFields } from '@services/users/update-fields'
import { getFollowTopicsRecipients } from '@services/engagement-emails/engagement-email-recipients'
import { processSendFollowTopicsEmail } from './follow-topics.mts'

const quietModerationCommunity = {
  communityId: '01900000-0000-7000-8000-000000000002',
  name: 'Travel Deals',
  url: 'https://voucha.ai/communities/travel-deals',
  pendingPostReviews: 1,
  pendingApplications: 1,
  pendingReports: 0,
  escalatedItems: 0,
  suspectedBanEvaders: 0,
  newMembers: 0,
  departedMembers: 0,
  netMemberChange: 0,
  totalActiveMembers: 0,
  newDiscussionPosts: 0,
  newReviewPosts: 0,
  newExperiencePosts: 0,
  topDiscussionTitle: null,
  topDiscussionReplyCount: 0,
  activeMemberCount: 0,
  activeMemberRate: 0,
}

describe('engagement email preference suppression', () => {
  beforeEach(() => {
    vi.stubEnv(
      'VOUCHA_STORED_SECRET_ENCRYPTION_KEYS',
      'test:raw32:this fake test key is not secret',
    )
    vi.restoreAllMocks()
    vi.spyOn(ses, 'sendEmail').mockResolvedValue({} as never)
  })

  afterEach(() => vi.unstubAllEnvs())

  async function queueRecommendation() {
    const { id } = await createTestUser()
    await expect(isEngagementEmailsEnabled(id)).resolves.toBe(true)
    await expect(claimEngagementEmailSend(id, 'follow_topics')).resolves.toBe(true)
    const send = () =>
      processSendFollowTopicsEmail(
        { userId: id },
        {
          topics: [{ name: 'Travel', url: 'https://voucha.ai/topic/travel' }],
          ...createTestNotificationEmailFooter(),
        },
      )
    return { id, send }
  }

  it('suppresses a queued recommendation during suspension and restores eligibility on lift', async () => {
    const { id, send } = await queueRecommendation()
    await suspendTestUser(id)
    await expect(isEngagementEmailsEnabled(id)).resolves.toBe(false)
    await expect(send()).resolves.toBeNull()
    expect(ses.sendEmail).not.toHaveBeenCalled()
    await unsuspendTestUser(id)
    await expect(isEngagementEmailsEnabled(id)).resolves.toBe(true)
  })

  it('skips a queued recommendation after the recipient is deleted', async () => {
    const { id, send } = await queueRecommendation()
    await softDeleteUser(id)
    await expect(isEngagementEmailsEnabled(id)).resolves.toBe(false)
    await expect(send()).resolves.toEqual({
      status: 'skipped',
      reason: 'no_verified_email',
      userId: id,
    })
    expect(ses.sendEmail).not.toHaveBeenCalled()
  })

  it('skips queued sends after notification preferences are disabled', async () => {
    const user = await createTestUser()
    const { trackingKey, windowEnd } = await claimCurrentModerationSummaryForTest(user!.id)
    await claimEngagementEmailSend(user!.id, 'follow_topics')
    await updateUserFields(user!.id, {
      is_engagement_emails_enabled: false,
      is_moderation_emails_enabled: false,
    })

    await expect(
      processSendFollowTopicsEmail(
        { userId: user!.id },
        {
          topics: [{ name: 'Travel', url: 'https://voucha.ai/topic/travel' }],
          ...createTestNotificationEmailFooter(),
        },
      ),
    ).resolves.toBeNull()
    await expect(
      processSendCommunityModerationSummaryEmail(
        { userId: user!.id, trackingKey, windowEnd },
        {
          generatedForDate: '2026-07-11',
          ...createTestModerationEmailFooter(),
          ...moderationSummaryVariableDefaults(),
          communities: [quietModerationCommunity],
        },
      ),
    ).resolves.toBeNull()
    expect(ses.sendEmail).not.toHaveBeenCalled()
  })

  it('stops selecting and sending engagement emails once processing is restricted', async () => {
    const user = await createTestUser()
    await expect(getFollowTopicsRecipients([user!.id])).resolves.toHaveLength(1)

    await updateUserFields(user!.id, { processing_restricted_at: true })

    await expect(getFollowTopicsRecipients([user!.id])).resolves.toEqual([])
    await claimEngagementEmailSend(user!.id, 'follow_topics')
    await expect(
      processSendFollowTopicsEmail(
        { userId: user!.id },
        {
          topics: [{ name: 'Travel', url: 'https://voucha.ai/topic/travel' }],
          ...createTestNotificationEmailFooter(),
        },
      ),
    ).resolves.toBeNull()
    expect(ses.sendEmail).not.toHaveBeenCalled()
  })
})
