import { describe, expect, it } from 'vitest'
import { HOSTNAME_ELECTION_CONFIG } from '../hostname/config.mts'
import { POST_ELECTION_CONFIG } from '../post/config.mts'
import { TOPIC_ELECTION_CONFIG } from '../topic/config.mts'
import { USER_VOUCH_ELECTION_CONFIG } from '../user-vouch/config.mts'
import { readElectionById } from './election-read-queries.mts'

describe('readElectionById', () => {
  const id = '00000000-0000-0000-0000-000000000000'

  it.each([POST_ELECTION_CONFIG, HOSTNAME_ELECTION_CONFIG, USER_VOUCH_ELECTION_CONFIG])(
    'rejects a mismatched deletion policy for $entityTable',
    async config => {
      const mismatched = { ...config, deletedAtFilter: !config.deletedAtFilter }
      await expect(readElectionById(mismatched, id)).rejects.toThrow(
        `Unsupported election entityTable: ${config.entityTable}`,
      )
    },
  )

  it('rejects an election without a registered reader', async () => {
    await expect(readElectionById(TOPIC_ELECTION_CONFIG, id)).rejects.toThrow(
      'Unsupported election entityTable: topics',
    )
  })
})
