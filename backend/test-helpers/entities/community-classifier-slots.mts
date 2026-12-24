import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Gives the user the community's classifier slot without the plan and role checks of a claim. */
export async function insertTestCommunityClassifierSlot(
  communityId: string,
  userId: string,
): Promise<void> {
  await write(sql`/* insertTestCommunityClassifierSlot */
    INSERT INTO community_classifier_slots (community_id, user_id, slot_number)
    VALUES (${communityId}, ${userId}, 1)`)
}

export async function getTestCommunityClassifierSlotHolder(
  communityId: string,
): Promise<string | null> {
  const { rows } = await write<{ user_id: string }>(
    sql`/* getTestCommunityClassifierSlotHolder */
    SELECT user_id FROM community_classifier_slots WHERE community_id = ${communityId}`,
  )
  return rows[0]?.user_id ?? null
}
