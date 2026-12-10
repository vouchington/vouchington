import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function deleteTestReportIntegrityFixtures(userIds: string[]): Promise<void> {
  if (userIds.length === 0) return
  await write(sql`/* deleteTestReportIntegrityFixtures.penalties */
    DELETE FROM report_abuse_penalties WHERE user_id = ANY(${userIds}::uuid[])`)
  await write(sql`/* deleteTestReportIntegrityFixtures.flags */
    DELETE FROM report_integrity_flags WHERE reported_user_id = ANY(${userIds}::uuid[])`)
}
