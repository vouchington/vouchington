import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import {
  insertConversationMessage,
  type NewConversationMessage,
  type StoredConversationMessage,
} from './conversation-message-insert.mts'

/** A new participant is durable only when their first message commits. */
export async function createMessageWithAdmission(
  input: NewConversationMessage,
  beforeInsert: (query: TransactionQuery) => Promise<void>,
  query?: TransactionQuery,
): Promise<StoredConversationMessage | undefined> {
  if (!query) {
    await using transaction = await beginTransaction()
    const stored = await createMessageWithAdmission(input, beforeInsert, transaction)
    if (stored) await transaction.commit()
    return stored
  }
  await beforeInsert(query)
  return insertConversationMessage(input, query)
}
