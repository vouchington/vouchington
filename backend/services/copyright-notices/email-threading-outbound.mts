import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { copyrightSesMessageId } from './email-thread-references.mts'

type OutboundCopyrightEmailThreadMatch = {
  noticeId: string
  matchedIntakeId: null
  matchedReference: string
}

type OutboundLookup = OutboundCopyrightEmailThreadMatch | 'ambiguous' | null

export async function findOutboundCopyrightEmailThreadMatch(
  references: string[],
  transaction?: TransactionQuery,
): Promise<OutboundLookup> {
  if (transaction) return readOutboundCopyrightEmailThreadMatch(references, transaction)
  await using owned = await beginTransaction()
  const match = await readOutboundCopyrightEmailThreadMatch(references, owned)
  await owned.commit()
  return match
}

async function readOutboundCopyrightEmailThreadMatch(
  references: string[],
  transaction: TransactionQuery,
): Promise<OutboundLookup> {
  const messageIds = references.map(copyrightSesMessageId)
  const { rows } = await transaction<{
    noticeId: string
    referencePosition: number
  }>(sql`/* findOutboundCopyrightEmailThreadMatch */
    SELECT copyright_notice_id AS "noticeId",
      min(array_position(${messageIds}::text[], trim(BOTH '<>' FROM amazon_ses_message_id))) AS "referencePosition"
    FROM copyright_notice_delivery_work_items
    WHERE channel = 'email' AND state = 'sent' AND amazon_ses_message_id IS NOT NULL
      AND copyright_notice_id IS NOT NULL
      AND trim(BOTH '<>' FROM amazon_ses_message_id) = ANY(${messageIds})
    GROUP BY copyright_notice_id
    ORDER BY copyright_notice_id
    LIMIT 2
  `)
  if (rows.length > 1) return 'ambiguous'
  const row = rows[0]
  if (!row) return null
  const matchedReference = references[row.referencePosition - 1]
  if (!matchedReference) return null
  return { noticeId: row.noticeId, matchedReference, matchedIntakeId: null }
}
