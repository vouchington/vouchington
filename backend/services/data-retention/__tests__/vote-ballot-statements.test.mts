import { beforeAll, describe, expect, it } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import { beginTransaction } from '@voucha/test-helpers'
import {
  createRetentionBallotParents,
  retentionBallots,
} from '@voucha/test-helpers/entities/retention-ballots'
import { deleteSupersededVoteBallots } from '../delete-superseded-vote-ballots.mts'
import { listOlderVoteBallotsForSuperseder } from '../list-older-vote-ballots.mts'
import { voteTables } from '../vote-ballot-tables.mts'

describe('ballot retention statements', () => {
  let parents: Awaited<ReturnType<typeof createRetentionBallotParents>>
  beforeAll(async () => {
    parents = await createRetentionBallotParents()
  })

  it.each(voteTables)(
    'keeps the older $table ballot until its superseder exists, then lists and deletes only the older ballot',
    async config => {
      const ballots = await retentionBallots(parents, config)
      const { entityId, userId } = ballots
      const now = Date.now()
      const olderId = uuidv7({ msecs: now - 2000 })
      const newerId = uuidv7({ msecs: now - 1000 })
      const ids = [olderId, newerId]
      await using query = await beginTransaction()
      await ballots.insert(query, olderId)
      const missing = await deleteSupersededVoteBallots(query, config.table, [
        entityId,
        userId,
        [olderId],
        newerId,
      ])
      expect(missing.rows).toEqual([{ deleted: 0 }])
      expect(await ballots.ids(query, ids)).toEqual([olderId])

      await ballots.insert(query, newerId)
      const values: (string | number)[] = [entityId, userId, newerId, uuidv7(), 2]
      if (config.table === 'post_votes') values.push(uuidv7())
      const older = await listOlderVoteBallotsForSuperseder(query, config.table, values)
      expect(older.rows).toEqual([{ id: olderId, protected_source: false }])
      const deleted = await deleteSupersededVoteBallots(query, config.table, [
        entityId,
        userId,
        [olderId],
        newerId,
      ])
      expect(deleted.rows).toEqual([{ deleted: 1 }])
      expect(await ballots.ids(query, ids)).toEqual([newerId])
    },
  )
})
