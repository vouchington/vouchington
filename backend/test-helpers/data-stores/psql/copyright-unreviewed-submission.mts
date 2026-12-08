import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import sql from 'sql-template-strings'
import { copyrightSubmissionPurpose } from '../../../services/copyright-notices/submissions.mts'

export async function insertUnreviewedCopyrightSubmission(input: {
  noticeId: string
  kind: 'appeal' | 'counter_notice' | 'court_or_ccb_hold'
  receivedAt: Date
}): Promise<string> {
  // The staff queue decrypts these bodies, so they are real ciphertext, not placeholders.
  const { rows } = await write<{ id: string }>(
    sql`/* insertUnreviewedCopyrightSubmission:id */ SELECT uuidv7() AS id`,
  )
  const submissionId = rows[0]!.id
  const body =
    input.kind === 'appeal'
      ? { reason: `Unreviewed appeal ${randomUUID()}` }
      : { name: `Unreviewed ${input.kind} ${randomUUID()}` }
  const ciphertext = encryptSecret(JSON.stringify(body), copyrightSubmissionPurpose(submissionId))
  await write(sql`/* insertUnreviewedCopyrightSubmission */
    INSERT INTO copyright_notice_submissions (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext)
    VALUES (${submissionId}, ${input.noticeId}, ${input.kind}, ${input.receivedAt}, 'staff', ${ciphertext})`)
  return submissionId
}
