import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function seedRevenueWindow(membershipId: string, userId: string): Promise<void> {
  await write(sql`/* seedRevenueWindow */
      INSERT INTO membership_changes (id, membership_id, user_id, change_type) VALUES
        (uuidv7(INTERVAL '-2 days'), ${membershipId}, ${userId}, 'upgrade'),
        (uuidv7(), ${membershipId}, ${userId}, 'downgrade'),
        (uuidv7(), ${membershipId}, ${userId}, 'cancellation')`)
}
