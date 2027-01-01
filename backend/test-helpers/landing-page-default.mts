import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Inserts the promotion target first so the unique-index regression has a checked heap order. */
export async function insertTestLandingPagesInPromotionOrder(userId: string) {
  await using query = await beginTransaction()
  const { rows: targets } = await query<{ id: string }>(
    sql`/* insertTestLandingPagesInPromotionOrder:target */
    INSERT INTO user_landing_pages (user_id, title, slug, is_default)
    VALUES (${userId}, 'Earlier target', 'earlier-target', FALSE) RETURNING id
  `,
  )
  const targetId = targets[0]!.id
  const { rows: defaults } = await query<{ id: string }>(
    sql`/* insertTestLandingPagesInPromotionOrder:default */
    INSERT INTO user_landing_pages (user_id, title, slug, is_default)
    VALUES (${userId}, 'Later default', 'later-default', TRUE) RETURNING id
  `,
  )
  const defaultId = defaults[0]!.id
  const { rows } = await query<{ target_precedes_default: boolean }>(
    sql`/* insertTestLandingPagesInPromotionOrder:rowOrder */
    SELECT target.ctid < current_default.ctid AS target_precedes_default
    FROM user_landing_pages target, user_landing_pages current_default
    WHERE target.id = ${targetId} AND current_default.id = ${defaultId}
  `,
  )
  await query.commit()
  return { targetId, defaultId, targetPrecedesDefault: rows[0]!.target_precedes_default }
}

/** Clears any default landing page for a user so promotion tests can exercise nothing-to-clear. */
export async function clearTestLandingPageDefault(userId: string): Promise<void> {
  await write(
    sql`/* clearTestLandingPageDefault */ UPDATE user_landing_pages SET is_default = FALSE WHERE user_id = ${userId}`,
  )
}
