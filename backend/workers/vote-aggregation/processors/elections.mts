import type { Job } from 'glide-mq'
import { ELECTIONS_DEDUPLICATION_TTL_MS } from '@queues/vote-aggregation/config'
import type { ElectionJobData } from '@queues/background/enqueues/vote-aggregation-jobs'
import { updateTopicElectionVoteStats } from '@services/elections-votes/topic'
import { updateHostnameElectionVoteStats } from '@services/elections-votes/hostname'
import { updateAgentModerationElectionVoteStats } from '@services/elections-votes/agent-moderation'
import { updatePostElectionVoteStats } from '@services/elections-votes/post'
import {
  createEntityRelationElectionTarget,
  updateEntityRelationElectionVoteStats,
} from '@services/elections-votes/entity-relation'
import { updateRssFeedItemElectionVoteStats } from '@services/elections-votes/rss-feed-item'
import { updateUserVouchElectionVoteStats } from '@services/elections-votes/user-vouch'

const WINDOW_START_MARGIN_MS = 1_000

export async function processElection(job: Job<ElectionJobData>): Promise<void> {
  const { electionId, orderingKey } = job.data
  // Votes cast while the throttle window was open share this recount. The margin covers the time
  // between creating the job and opening the window.
  const votesBefore = new Date(
    job.timestamp + ELECTIONS_DEDUPLICATION_TTL_MS + WINDOW_START_MARGIN_MS,
  )

  switch (job.data.orderingKey) {
    case 'topic':
      await updateTopicElectionVoteStats(electionId, votesBefore)
      break
    case 'hostname':
      await updateHostnameElectionVoteStats(electionId, votesBefore)
      break
    case 'agent_moderation':
      await updateAgentModerationElectionVoteStats(electionId, votesBefore)
      break
    case 'post':
      await updatePostElectionVoteStats(electionId, votesBefore)
      break
    case 'entity_relation': {
      const target = createEntityRelationElectionTarget(electionId, job.data.relationTable)
      await updateEntityRelationElectionVoteStats(target, votesBefore)
      break
    }
    case 'rss_feed_item':
      await updateRssFeedItemElectionVoteStats(electionId, votesBefore)
      break
    case 'user_vouch':
      await updateUserVouchElectionVoteStats(electionId, votesBefore)
      break
    default:
      throw new Error(`Unknown ordering key: ${orderingKey}`)
  }
}
