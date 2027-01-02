import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { lockCopyrightCaseForWrite } from './case-write-lock.mts'
import { findOutboundCopyrightEmailThreadMatch } from './email-threading-outbound.mts'
import {
  copyrightSesMessageId,
  normalizedCopyrightEmailReplyValues,
  type CopyrightEmailReplyHeaders,
} from './email-thread-references.mts'
import { logger } from '@ts-shared/utils/logger'

export type CopyrightEmailThreadMatch = Exclude<
  Awaited<ReturnType<typeof findOutboundCopyrightEmailThreadMatch>>,
  'ambiguous' | null
>

export async function matchCopyrightEmailReply(
  intakeId: string,
  headers: CopyrightEmailReplyHeaders,
): Promise<CopyrightEmailThreadMatch | null> {
  const references = normalizedCopyrightEmailReplyValues(headers)
  if (references.length === 0) return null

  await using transaction = await beginTransaction()
  const match = await findOutboundCopyrightEmailThreadMatch(references, transaction)
  if (!match || match === 'ambiguous') return null
  await lockCopyrightCaseForWrite(match.noticeId, transaction)
  const { rowCount } = await transaction(sql`/* matchCopyrightEmailReply */
    UPDATE copyright_notice_email_intakes intake
    SET copyright_notice_id = notice.id, link_kind = 'thread', correspondence_action = 'pending'
    FROM copyright_notices notice
    WHERE intake.id = ${intakeId} AND intake.copyright_notice_id IS NULL
      AND intake.erased_at IS NULL AND intake.raw_storage_object_id IS NOT NULL
      AND intake.review_decision IS NULL AND notice.id = ${match.noticeId}
  `)
  if (!rowCount) return null
  await transaction.commit()
  logger.info('Matched a copyright email reply to an outbound message', {
    event: 'copyright_email_outbound_reply_matched',
    ses_domain_stripped: copyrightSesMessageId(match.matchedReference) !== match.matchedReference,
  })
  return match
}
