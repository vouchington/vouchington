import type { QueryExecutor } from '@data-stores/psql/types'
import { describe, expect, it, vi } from 'vitest'
import {
  deletedUserBallotFamilies,
  deleteDeletedUserBallotKeys,
  getDeletedUserBallotFamily,
  inspectDeletedUserBallotOwners,
} from './deleted-user-ballot-page.mts'

describe('deleted-user ballot identifiers', () => {
  it.each(deletedUserBallotFamilies)(
    'inspects and deletes %s using its schema column',
    async table => {
      const family = getDeletedUserBallotFamily(table)
      const record = vi.fn<(...args: Parameters<QueryExecutor>) => void>()
      const query: QueryExecutor = async (...args) => {
        record(...args)
        return { command: 'SELECT', fields: [], oid: 0, rowCount: 0, rows: [] }
      }
      await inspectDeletedUserBallotOwners(query, family, null, 'upper', 1)
      await deleteDeletedUserBallotKeys(query, family, 'owner', [
        { entity_id: 'entity', id: 'vote' },
      ])
      expect(record.mock.calls[0]?.[0]).toContain(`FROM ${table} WHERE user_id = owner.id`)
      expect(record.mock.calls[0]?.[0]).toContain(`ORDER BY ${family.entityColumn}, id DESC`)
      expect(record.mock.calls[1]?.[0]).toContain(`DELETE FROM ${table} vote`)
      expect(record.mock.calls[1]?.[0]).toContain(`vote.${family.entityColumn} = key.entity_id`)
    },
  )
})
