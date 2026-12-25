import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { bloomFilters as bloomQueue } from '@queues/bloom-filters/queues'
import {
  backfillUserBookmarkBloomFilter,
  checkBookmarkBloomCandidatesByRelations,
} from './bloom-filter.mts'
import './register-bookmark-bloom-handler.mts'
import { upsertUserVouchElectionVotes } from '@services/elections-votes/user-vouch'
import { createTestUser } from '@voucha/test-helpers'
import { useOwnBloomKeys } from '@voucha/test-helpers/own-bloom-keys'

const MUTE_TABLE = 'relation__user__mute__user'

describe('a mute written by a vouch vote whose Bloom add fails', () => {
  it('is visible to a backfill that starts as soon as the failure is handled', async () => {
    const keys = useOwnBloomKeys()
    const [voter, target] = [await createTestUser(), await createTestUser()]
    await backfillUserBookmarkBloomFilter(voter.id)

    // The failed add asks for a covering backfill. Run one right then, as a free worker would.
    const originalAdd = bloomQueue.add
    const add = vi.spyOn(bloomQueue, 'add').mockImplementationOnce(async (...args) => {
      await backfillUserBookmarkBloomFilter(voter.id)
      return Reflect.apply(originalAdd, bloomQueue, args)
    })
    onTestFinished(() => add.mockRestore())
    keys.failNextAdd()

    await upsertUserVouchElectionVotes(voter.id, [{ entityId: target.id, score: -2 }])

    expect(add).toHaveBeenCalled()
    const candidates = await checkBookmarkBloomCandidatesByRelations(
      voter.id,
      [MUTE_TABLE],
      [target.id],
    )
    expect(candidates[MUTE_TABLE]!.results).toEqual([true])
  })
})
