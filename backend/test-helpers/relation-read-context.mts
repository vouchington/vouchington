import { write } from '@data-stores/psql'

export async function makeRelationParticipantPrivateForTest(postId: string): Promise<void> {
  await write(
    `/* makeRelationParticipantPrivateForTest */
    UPDATE posts SET privacy = 'private', broadcast = 'followers' WHERE id = $1::uuid`,
    [postId],
  )
}
