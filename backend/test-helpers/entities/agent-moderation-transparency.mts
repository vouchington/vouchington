/**
 * The transparency projection stamped on an agent moderation row
 */

import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function setTestAgentModerationTransparencyCategory(
  moderationId: string,
  category: 'agent_moderation' | 'community_ai',
): Promise<void> {
  await write(
    sql`/* setTestAgentModerationTransparencyCategory */
    UPDATE agent_moderations
    SET moderation_transparency_category = ${category}
    WHERE id = ${moderationId}::uuid
  `,
  )
}

export async function getTestAgentModerationTransparencyStamp(
  moderationId: string,
): Promise<{ category: string | null; communityId: string | null } | null> {
  const { rows } = await read<{ category: string | null; communityId: string | null }>(
    sql`/* getTestAgentModerationTransparencyStamp */
    SELECT moderation_transparency_category AS category,
      moderation_transparency_community_id AS "communityId"
    FROM agent_moderations
    WHERE id = ${moderationId}::uuid
  `,
  )
  return rows[0] ?? null
}
