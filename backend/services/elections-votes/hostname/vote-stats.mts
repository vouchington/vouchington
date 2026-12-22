import { createVoteStatsUpdater } from '../shared/entity-service.mts'
import { HOSTNAME_ELECTION_CONFIG } from './config.mts'
import { invalidate } from '@services/entity-cache/invalidate'

export const updateHostnameElectionVoteStats = createVoteStatsUpdater(HOSTNAME_ELECTION_CONFIG, {
  // Cached hostnames carry the same vote totals as the election.
  invalidate: async hostnameId => {
    await Promise.all([
      invalidate.hostname_elections(hostnameId),
      invalidate.url_hostnames(hostnameId),
    ])
  },
})
