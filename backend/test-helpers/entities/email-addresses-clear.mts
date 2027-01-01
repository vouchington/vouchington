import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Clears any primary email flag for a user so promotion tests can exercise nothing-to-clear. */
export async function clearPrimaryEmailForUser(userId: string): Promise<void> {
  await write(
    sql`/* clearPrimaryEmailForUser */ UPDATE user_email_addresses SET is_primary = FALSE WHERE user_id = ${userId}`,
  )
}
