import { describe, expect, it, vi } from 'vitest'
import type { TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { deleteExpiredLoginTokens } from '../cleanup-expired-login-tokens.mts'

const cutoff = new Date('2026-03-02T00:00:00Z')
const lower = new Date('2026-03-01T00:00:00Z')
const upperId = getMinUuidv7ForDate(cutoff)
const lowerId = getMinUuidv7ForDate(lower)
const cursorId = getMinUuidv7ForDate(new Date('2026-03-01T12:00:00Z'))
const cursor = {
  cursor_id: cursorId,
  cursor_at: null,
  cursor_partition_key: null,
  sweep_cutoff_at: cutoff,
}

describe.each(['email_address_login_tokens', 'phone_number_login_tokens'] as const)(
  '%s retention',
  name => {
    it.each([
      {
        range: 'id < $1::uuid',
        limit: '$2',
        start: undefined,
        after: undefined,
        binds: [upperId, 7],
      },
      {
        range: 'id < $1::uuid AND id > $2::uuid',
        limit: '$3',
        start: undefined,
        after: cursor,
        binds: [upperId, cursorId, 7],
      },
      {
        range: 'id < $1::uuid AND id >= $2::uuid',
        limit: '$3',
        start: lower,
        after: undefined,
        binds: [upperId, lowerId, 7],
      },
      {
        range: 'id < $1::uuid AND id >= $2::uuid AND id > $3::uuid',
        limit: '$4',
        start: lower,
        after: cursor,
        binds: [upperId, lowerId, cursorId, 7],
      },
    ])('deletes one page for $range', async ({ range, limit, start, after, binds }) => {
      const query = vi
        .fn<TransactionQuery>()
        .mockResolvedValue({ rows: [], command: 'DELETE', fields: [], oid: 0, rowCount: 0 })
      await deleteExpiredLoginTokens(query as TransactionQuery, name, cutoff, 7, after, start)
      expect(query.mock.calls).toEqual([
        [
          `/* deleteAuthSessionRetentionTokenPage */
     DELETE FROM ${name}
     WHERE id = ANY(ARRAY(
       SELECT id FROM ${name} WHERE ${range} ORDER BY id LIMIT ${limit}
     )) AND ${range}
     RETURNING id`,
          binds,
        ],
      ])
    })
  },
)
