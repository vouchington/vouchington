import { isForeignKeyViolation } from '@vouchington/postgres'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import { verifiedDisplayNameSql } from '@data-stores/psql/verified-display-name-sql'
import { DELETED_USER_ID } from '@services/users/constants'
import { isModerationStaff, isUserCommunityModerator } from './authorization.mts'
import type { CreateUserModNoteInput } from './parse.mts'
import type { UserModNote } from './config.mts'
import { recordModeratorAction } from '@services/moderator-actions'

export async function createUserModNote(
  currentUser: PrivateUser,
  input: CreateUserModNoteInput,
): Promise<UserModNote> {
  assert(input.targetUserId !== DELETED_USER_ID, 422, 'Cannot add notes to the tombstone user')

  if (input.communityId === null) {
    assert(isModerationStaff(currentUser), 403, 'Only site staff can create global moderator notes')
  } else if (!isModerationStaff(currentUser)) {
    assert(
      await isUserCommunityModerator(currentUser, input.communityId),
      403,
      'You do not moderate this community',
    )
  }

  try {
    const { rows } = await write<UserModNote>(
      sql`/* createUserModNote */
      WITH target_check AS (
        SELECT id FROM users
        WHERE id = ${input.targetUserId}
          AND deleted_at IS NULL
        LIMIT 1
      )
      , inserted AS (
        INSERT INTO user_moderator_notes (target_user_id, author_user_id, community_id, body)
        SELECT ${input.targetUserId}, ${currentUser.id}, ${input.communityId}, ${input.body}
        FROM target_check
        RETURNING id, created_at, target_user_id, author_user_id, community_id, body, deleted_at
      )
      SELECT n.id, n.created_at, n.target_user_id, n.author_user_id,
        author.username AS author_username,
        `.append(verifiedDisplayNameSql('author')).append(sql` AS author_display_name,
        CASE WHEN n.author_user_id IS NULL THEN NULL ELSE author.id IS NULL END AS author_is_deleted,
        n.community_id, community.name AS community_name, n.body, n.deleted_at
      FROM inserted n
      LEFT JOIN users author ON author.id = n.author_user_id AND author.deleted_at IS NULL
      LEFT JOIN communities community ON community.id = n.community_id
    `),
    )

    const note = rows[0]
    assert(note, 404, 'Target user not found')
    await recordModeratorAction(currentUser.id, {
      actionType: 'warn',
      communityId: input.communityId,
      targetUserId: input.targetUserId,
    })
    return note
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      assert(false, 422, 'Community not found')
    }
    throw err
  }
}
