import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import type { DirectMessage } from './types.mts'
import { conversationMessageInsert } from './conversation-message-insert.mts'

/** A new participant is durable only when their first message commits. */
export async function createMessageWithAdmission(
  currentUserId: string,
  provenance: ContentProvenance,
  conversationId: string,
  bodyText: string,
  beforeInsert: (query: TransactionQuery) => Promise<void>,
  query?: TransactionQuery,
): Promise<DirectMessage | undefined> {
  if (!query) {
    await using transaction = await beginTransaction()
    const message = await createMessageWithAdmission(
      currentUserId,
      provenance,
      conversationId,
      bodyText,
      beforeInsert,
      transaction,
    )
    if (message) await transaction.commit()
    return message
  }
  await beforeInsert(query)
  const { rows } = await query<DirectMessage>(
    conversationMessageInsert(currentUserId, provenance, conversationId, bodyText),
  )
  return rows[0]
}
