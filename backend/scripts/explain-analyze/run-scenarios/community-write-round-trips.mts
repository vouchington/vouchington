import { beginTransaction, read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { hashCommunityInviteCode } from '@services/communities/invites/code'
import { redeemInviteCode } from '@services/communities/invites/redeem'
import { addConversationParticipant } from '@services/messaging'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { withRolledBackCapture } from './rollback-capture.mts'

// The conversation row and its active participants come back in one read. The owner is already a
// participant, so the call stops at the duplicate check after that read.
export async function runParticipantRead(): Promise<void> {
  const { rows } = await read<{ conversation_id: string; user_id: string }>(
    `/* explainParticipantReadFixture */
      SELECT cp.conversation_id, cp.user_id
      FROM conversations c
      JOIN conversation_participants cp ON cp.conversation_id = c.id AND cp.removed_at IS NULL
      WHERE c.channel_type = 'direct_message'
        AND c.created_by_id = cp.user_id
      ORDER BY c.id
      LIMIT 1`,
  )
  const fixture = rows[0]
  if (!fixture) throw new Error('The participant scenario needs a seeded direct conversation')
  registerScenarioContract('conversation-participant-add-read', {
    expectations: [
      // Both modes read one conversation and its one participant; budgets add 20%.
      { kind: 'maxProcessedRows', relation: 'conversations', max: 2 },
      { kind: 'maxProcessedRows', relation: 'conversation_participants', max: 2 },
    ],
  })
  await runAndCapture(
    'conversation-participant-add-read',
    async () => {
      await addConversationParticipant(fixture.user_id, fixture.conversation_id, fixture.user_id)
        .then(() => {
          throw new Error('The owner is already a participant')
        })
        .catch((err: unknown) => {
          if ((err as { status?: number }).status !== 409) throw err
        })
    },
    undefined,
    'addConversationParticipant:participants',
  )
}

// Accept the invite and add the member in one statement. Roll back the acceptance before EXPLAIN
// replays it against the pending fixture.
export async function runInviteRedeem(communityId: string): Promise<void> {
  const { rows: invitees } = await read<{ id: string }>(
    sql`/* explainInviteeFixture */
      SELECT u.id FROM users u
      WHERE u.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM community_members m WHERE m.community_id = ${communityId} AND m.user_id = u.id
        )
      ORDER BY u.id
      LIMIT 1`,
  )
  const inviteeId = invitees[0]?.id
  if (!inviteeId) throw new Error('The invite scenario needs a user outside the seeded community')
  const code = 'explain-invite-fixture'
  const codeHash = hashCommunityInviteCode(code)
  await using transaction = await beginTransaction()
  await transaction(sql`/* explainInviteFixture */
    INSERT INTO community_invites (community_id, invited_by_id, invited_user_id, code_hash)
    VALUES (${communityId}, ${seedUser.id}, ${inviteeId}, ${codeHash})`)
  registerScenarioContract('community-invite-redeem', {
    expectations: [
      // Both modes find one invite and one inviter membership; budgets add 20%.
      { kind: 'maxProcessedRows', relation: 'community_invites', max: 4 },
      { kind: 'maxProcessedRows', relation: 'community_members', max: 2 },
    ],
  })
  await runAndCapture(
    'community-invite-redeem',
    () =>
      withRolledBackCapture(transaction, () =>
        redeemInviteCode(inviteeId, code, { query: transaction }),
      ),
    undefined,
    'redeemInviteCode:accept',
    { transaction },
  )
}
