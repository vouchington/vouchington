import type { QueryOptions } from '@data-stores/psql/types'
import {
  createPaginationParser,
  decodeScopedPreciseTimestampCursor,
  encodeScopedPreciseTimestampCursor,
} from '@modules/pagination'
import type { PrivateUser } from '@services/users/types'
import {
  copyrightStaffEmailIntakeQueueCursorScope,
  searchCopyrightStaffEmailIntakes,
} from './read-models-staff-email-intakes.mts'

export const copyrightEmailIntakeQueueParser = createPaginationParser({
  cursor: { type: 'precise_timestamp' },
  limit: { min: 1, max: 100, default: 100 },
})

export async function listCopyrightStaffEmailIntakePage(
  currentUser: PrivateUser,
  args: { after?: string; limit: number; intakeIds?: readonly string[] },
  options: QueryOptions = {},
) {
  const after = args.after
    ? decodeScopedPreciseTimestampCursor(
        args.after,
        copyrightStaffEmailIntakeQueueCursorScope,
        'Invalid copyright email intake queue cursor',
      )
    : undefined
  const { intakes, hasNextPage, endCursor } = await searchCopyrightStaffEmailIntakes(currentUser, {
    ...options,
    limit: args.limit,
    after,
    intakeIds: args.intakeIds,
  })
  const cursorFor = (timestamp: string, id: string) =>
    encodeScopedPreciseTimestampCursor(timestamp, id, copyrightStaffEmailIntakeQueueCursorScope)
  return {
    copyright_email_intakes: intakes.map(({ cursor_received_at: _, ...intake }) => intake),
    page_info: {
      has_next_page: hasNextPage,
      start_cursor: intakes[0] ? cursorFor(intakes[0].cursor_received_at, intakes[0].id) : null,
      end_cursor: endCursor ? cursorFor(endCursor.timestamp, endCursor.id) : null,
    },
  }
}
