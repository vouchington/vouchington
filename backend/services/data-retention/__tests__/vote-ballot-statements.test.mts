import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { beginTransaction } from '@voucha/test-helpers'
import { deleteSupersededVoteBallots } from '../delete-superseded-vote-ballots.mts'
import { listOlderVoteBallotsForSuperseder } from '../list-older-vote-ballots.mts'
import { voteTables } from '../vote-ballot-tables.mts'

describe('ballot retention statements', () => {
  it.each(voteTables)(
    'reads and deletes no ballots for a missing superseder in $table',
    async ({ table }) => {
      await using query = await beginTransaction()
      const entityId = randomUUID()
      const userId = randomUUID()
      const supersederId = randomUUID()
      const values: (string | number)[] = [entityId, userId, supersederId, randomUUID(), 2]
      if (table === 'post_votes') values.push(randomUUID())
      const older = await listOlderVoteBallotsForSuperseder(query, table, values)
      expect(older.rows).toEqual([])
      const deleted = await deleteSupersededVoteBallots(query, table, [
        entityId,
        userId,
        [randomUUID()],
        supersederId,
      ])
      expect(deleted.rows).toEqual([{ deleted: 0 }])
    },
  )
})
