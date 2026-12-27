import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestTopic, insertTestTopicClaim } from '@voucha/test-helpers'
import { getTestNotificationPushIntentState } from '@voucha/test-helpers/entities/notification-push-intents'
import { listNotifications } from '@services/notifications/list'
import { renderNotificationText } from '@services/notifications/render-notification-text'
import { notificationTranslator } from '@services/notifications/notification-translator'
import { adminVerifyTopicClaim, rejectTopicClaim } from './admin-verify.mts'
import { revokeTopicClaim } from './revoke.mts'

describe('topic claim decision notifications', () => {
  it.each(['rejected', 'verified', 'revoked'] as const)(
    'delivers the %s decision only to the claimant',
    async decision => {
      const claimant = await createTestUser()
      const staff = await createTestUser({ administrator: true })
      const suffix = crypto.randomUUID()
      const topicId = await insertTestTopic({
        name: `Notice ${suffix}`,
        slug: `notice-${suffix}`,
        createdById: staff.id,
      })
      const claimId = await insertTestTopicClaim({
        topicId,
        claimantUserId: claimant.id,
        evidence: 'Private registration',
      })
      if (decision === 'rejected') await rejectTopicClaim(staff.id, claimId, 'Private reason')
      else await adminVerifyTopicClaim(staff.id, claimId)
      if (decision === 'revoked') await revokeTopicClaim(staff.id, claimId, 'Private reason')
      await expect(adminVerifyTopicClaim(staff.id, claimId)).rejects.toMatchObject({ status: 404 })
      const inbox = await listNotifications(claimant.id)
      const notices = Object.values(inbox.notifications).filter(
        n => n.entity_type === 'topic_claim',
      )
      expect(notices).toHaveLength(decision === 'revoked' ? 2 : 1)
      const notice = notices[0]!
      expect(notice).toMatchObject({
        kind: `topic_claim_${decision}`,
        user_id: claimant.id,
        params: {},
        target_path: `/topic-claims/${topicId}`,
        event_key: `topic_claim_${decision}:${claimId}`,
      })
      expect(JSON.stringify(inbox)).not.toContain('Private')
      expect(renderNotificationText(notificationTranslator('en'), notice, inbox)).toEqual({
        title: `Your topic claim was ${decision}`,
        body: '',
      })
      await expect(
        getTestNotificationPushIntentState(claimant.id, notice.id),
      ).resolves.toBeDefined()
      const staffInbox = await listNotifications(staff.id)
      expect(
        Object.values(staffInbox.notifications).filter(n => n.entity_type === 'topic_claim'),
      ).toEqual([])
    },
  )
})
