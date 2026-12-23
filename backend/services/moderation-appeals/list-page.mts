import type { QueryOptions } from '@data-stores/psql/types'
import { decodeScopedUuidCursor, encodeScopedUuidCursor } from '@modules/pagination'
import { listModerationAppeals } from './get.mts'
import type { ModerationAppealStatus } from './config.mts'
import type { AppealViewer } from './mask-appellant.mts'

export async function listModerationAppealPage(
  args: {
    appellantUserId?: string
    status?: ModerationAppealStatus
    limit?: number
    after?: string
    viewer?: AppealViewer
  } & QueryOptions,
) {
  const status = args.status ?? (args.appellantUserId ? undefined : 'pending')
  const cursorScope = `appeals:${status ?? 'all'}:${args.appellantUserId ?? 'staff-all'}:id-desc`
  const beforeId = args.after
    ? decodeScopedUuidCursor(args.after, cursorScope, 'Invalid cursor format').id
    : undefined
  const { appeals, hasNextPage } = await listModerationAppeals({
    status,
    appellantUserId: args.appellantUserId,
    limit: args.limit ?? 25,
    beforeId,
    viewer: args.viewer,
    query: args.query,
    readOnly: args.readOnly,
  })
  return {
    appeals,
    page_info: {
      has_next_page: hasNextPage,
      start_cursor: appeals[0] ? encodeScopedUuidCursor(appeals[0].id, cursorScope) : null,
      end_cursor:
        hasNextPage && appeals.at(-1)
          ? encodeScopedUuidCursor(appeals.at(-1)!.id, cursorScope)
          : null,
    },
  }
}
