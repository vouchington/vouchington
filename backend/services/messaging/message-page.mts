import { withPrimaryReads } from '@data-stores/psql'
import { defineQueryContract, queryEnum } from '@vouchington/pagination'
import {
  decodeUuidCursor,
  encodeCursor,
  isSimpleCursor,
  simplePaginationParser,
} from '@modules/pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { getPaginationLimitsForContract } from '@services/pagination'
import { getConversationMessages } from './get.mts'
import type { MessageQuery, MessageRequestValidation } from './my-message-request.mts'

export const messageConsistency = defineQueryContract({
  consistency: queryEnum(['primary'], {
    description:
      'Read the latest messages from the primary after a send or resolution conflict. Ignored for older pages.',
  }),
})

export async function listConversationMessagePage(
  conversationId: string,
  path: Record<string, string | undefined>,
  queryInput: MessageQuery,
  validate: MessageRequestValidation,
) {
  const { after: encodedAfter, limit } = simplePaginationParser.parse(
    queryInput,
    getPaginationLimitsForContract(simplePaginationParser.queryContract),
  )
  const query = prepareQueryForValidation(queryInput, {
    ...simplePaginationParser.queryContract,
    ...messageConsistency.queryContract,
  })
  if (queryInput.limit !== undefined) query.limit = limit
  validate({
    path,
    query,
  })
  const after = encodedAfter
    ? decodeUuidCursor(encodedAfter, isSimpleCursor, 'Invalid message cursor')
    : undefined

  const load = () => getConversationMessages(conversationId, { after, limit })
  // A lagging replica can silently omit an intervening reply after a send or resolution.
  const messages = await (!after && query.consistency === 'primary'
    ? withPrimaryReads(load)
    : load())
  const hasMore = messages.length > limit
  const results = hasMore ? messages.slice(1) : messages
  return {
    results,
    page_info: {
      has_next_page: hasMore,
      start_cursor: results.at(-1) ? encodeCursor({ id: results.at(-1)!.id }) : null,
      end_cursor: hasMore && results[0] ? encodeCursor({ id: results[0].id }) : null,
    },
  }
}
