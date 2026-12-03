import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { userHasLiveCommunityStaffRole } from '@services/community-member-vacations/live-staff'
import { admitConversationParticipants } from '@services/messaging/participant-admission'
import { getConversationNotificationContext } from '@services/notifications/get-conversation-notification-context'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, heavyFollowUser, seedPostId, seedUser } from '../run-support.mts'
import { withRolledBackCapture } from './rollback-capture.mts'

// The seeded community owner is admitted nowhere until this fixture. A live moderator is admitted
// inside a savepoint. After it rolls back, the notification read checks live staff visibility.
export async function runConversationParticipantAdmission(communityId: string): Promise<void> {
  await using transaction = await beginTransaction()
  const { rows } = await transaction<{ id: string }>(sql`/* explainParticipantAdmissionFixture */
    INSERT INTO conversations (channel_type, community_id, post_id, created_by_id)
    VALUES ('mod_internal', ${communityId}, ${seedPostId}, ${seedUser.id})
    RETURNING id
  `)
  const conversationId = rows[0]?.id
  if (!conversationId) throw new Error('The admission scenario needs a mod_internal conversation')
  await transaction(sql`/* explainParticipantAdmissionFixture */
    INSERT INTO conversation_participants (conversation_id, user_id, role, participant_slot)
    VALUES (${conversationId}, ${seedUser.id}, 'admin', 1)
  `)

  registerScenarioContract('conversation-participant-admission', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: [
          'idx_conversation_participants__conversation_user',
          'idx_conversation_participants__conversation_slot',
        ],
        queryContains: 'reactivated',
      },
      {
        kind: 'usesIndexes',
        indexes: [
          'idx_community_members__unique',
          'idx_community_members__active_moderators',
          'idx_community_members__active_moderator_user_id',
        ],
        anyOf: true,
        queryContains: 'userHasLiveCommunityStaffRole',
      },
      {
        kind: 'usesIndexes',
        indexes: [
          'idx_community_members__active_moderators',
          'idx_community_members__unique',
          'idx_community_members__active_moderator_user_id',
        ],
        anyOf: true,
        queryContains: 'mod-internal-recipients',
      },
      // Point lookups on one conversation and its two live staff. Budgets add headroom.
      { kind: 'maxProcessedRows', relation: 'conversation_participants', max: 8 },
      { kind: 'maxProcessedRows', relation: 'community_members', max: 8 },
      { kind: 'maxProcessedRows', relation: 'community_member_vacations', max: 8 },
      { kind: 'maxProcessedRows', relation: 'users', max: 8 },
    ],
  })

  await runAndCapture(
    'conversation-participant-admission',
    async () => {
      const live = await userHasLiveCommunityStaffRole(seedUser.id, communityId, {
        query: transaction,
      })
      if (!live) throw new Error('The seeded owner must be live community staff')
      await withRolledBackCapture(transaction, () =>
        admitConversationParticipants(transaction, conversationId, [
          { userId: heavyFollowUser.id, role: 'admin' },
        ]),
      )
      const context = await getConversationNotificationContext(conversationId, seedUser.id, {
        query: transaction,
      })
      if (context?.channel_type !== 'mod_internal') {
        throw new Error('The admission scenario must read a mod_internal thread')
      }
      if (!context.participant_user_ids.includes(heavyFollowUser.id)) {
        throw new Error('The live moderator must be a notification recipient')
      }
    },
    undefined,
    [
      'userHasLiveCommunityStaffRole',
      'admitConversationParticipants',
      'getConversationNotificationContext:mod-internal-recipients',
    ],
    { transaction },
  )
}
